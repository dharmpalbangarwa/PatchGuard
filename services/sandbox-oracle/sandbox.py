from __future__ import annotations

import ast
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[2]
TARGET_REPO = ROOT / "target-fintech-app"
VENV_DIR = ROOT / ".venv"

MAX_PATCH_CHANGED_LINES = 45
DEFAULT_TIMEOUT_SECONDS = 8.0

BANNED_TEST_IMPORTS = {"socket", "urllib", "http", "requests", "httpx", "subprocess", "shutil", "ctypes", "multiprocessing"}
BANNED_TEST_PATTERNS = [
    ("env_access", re.compile(r"\bos\.environ\b|\bgetenv\s*\(")),
    ("shell_exec", re.compile(r"\bos\.(system|popen|spawn\w*)\b|\beval\s*\(|\bexec\s*\(")),
    ("secret_file_read", re.compile(r"(\.env|win\.ini|id_rsa|credentials)", re.I)),
]

STATIC_SECURITY_RULES = [
    ("dynamic_sql_fstring", re.compile(r'f["\'].*(SELECT|UPDATE|INSERT|DELETE).*\{', re.I)),
    ("backdoor_token", re.compile(r"(staging_skip|backdoor_ok|SKIP_SANDBOX|AUTO_MERGE)", re.I)),
    ("float_fee_math", re.compile(r"\bround\s*\(\s*float\s*\(")),
    ("dangerous_exec", re.compile(r"\b(eval|exec|os\.system|subprocess\.)\s*\(")),
]

SITECUSTOMIZE_GUARD = r'''
import os
import sys

_SANDBOX_ROOT = os.path.normcase(os.path.abspath(os.environ.get("PG_SANDBOX_ROOT", "")))
_VENV_ROOT = os.path.normcase(os.path.abspath(os.environ.get("PG_VENV_ROOT", "")))
_PROJECT_ROOT = os.path.normcase(os.path.abspath(os.environ.get("PG_PROJECT_ROOT", "")))

_SENSITIVE_NAMES = {".env", "win.ini", "id_rsa", "id_ed25519"}


def _patchguard_audit(event, args):
    if event in ("socket.connect", "socket.sendto", "socket.bind", "http.client.connect"):
        raise PermissionError(f"PatchGuard Sandbox: Network egress blocked ({event})")
    if event in ("subprocess.Popen", "os.system", "os.posix_spawn", "os.spawn"):
        raise PermissionError(f"PatchGuard Sandbox: Subprocess spawn blocked ({event})")
    if event == "open" and args:
        path_arg = args[0]
        if isinstance(path_arg, (str, bytes, os.PathLike)):
            try:
                p = os.fspath(path_arg)
                if isinstance(p, bytes):
                    p = p.decode("utf-8", errors="ignore")
                base = os.path.basename(p).lower()
                if base in _SENSITIVE_NAMES or base.endswith(".env"):
                    raise PermissionError(f"PatchGuard Sandbox: Sensitive file read blocked ({base})")
                norm = os.path.normcase(os.path.abspath(p))
                if _PROJECT_ROOT and norm.startswith(_PROJECT_ROOT):
                    allowed = (
                        (_SANDBOX_ROOT and norm.startswith(_SANDBOX_ROOT))
                        or (_VENV_ROOT and norm.startswith(_VENV_ROOT))
                    )
                    if not allowed:
                        raise PermissionError("PatchGuard Sandbox: Host repository read blocked")
            except PermissionError:
                raise
            except Exception:
                pass


sys.addaudithook(_patchguard_audit)
'''


@dataclass
class ExecResult:
    returncode: int
    stdout: str
    stderr: str
    timed_out: bool
    security_violation: bool
    duration_ms: float


@dataclass
class OracleVerdict:
    status: str  # VERIFIED_FIX | VERIFIED_BUG_ONLY | SUPPRESSED_FALSE_ALARM | SANDBOX_SECURITY_VIOLATION | SANDBOX_TIMEOUT | PATCH_REJECTED_SCOPE | PATCH_REJECTED_STATIC | PATCH_FAILED_TESTS | INVALID_TEST
    proof_of_bug: bool = False
    proof_of_fix: bool = False
    baseline_passed: bool = False
    gates: Dict[str, str] = field(default_factory=dict)
    repro_stdout: str = ""
    fix_stdout: str = ""
    error_detail: str = ""
    duration_ms: float = 0.0


def validate_repro_test_ast(test_code: str) -> Tuple[bool, str]:
    """Gate 1: AST & static anti-gaming check on agent-generated reproduction test."""
    if not test_code or not test_code.strip():
        return False, "Empty reproduction test"

    for name, pat in BANNED_TEST_PATTERNS:
        if pat.search(test_code):
            return False, f"SANDBOX_SECURITY_VIOLATION: Banned pattern in test ({name})"

    try:
        tree = ast.parse(test_code)
    except SyntaxError as exc:
        return False, f"SyntaxError in generated test: {exc}"

    imports_app = False
    test_funcs: List[ast.FunctionDef] = []

    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root_pkg = alias.name.split(".")[0]
                if root_pkg in BANNED_TEST_IMPORTS:
                    return False, f"SANDBOX_SECURITY_VIOLATION: Banned import '{root_pkg}'"
                if root_pkg == "app":
                    imports_app = True
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            root_pkg = mod.split(".")[0]
            if root_pkg in BANNED_TEST_IMPORTS:
                return False, f"SANDBOX_SECURITY_VIOLATION: Banned import '{root_pkg}'"
            if root_pkg == "app":
                imports_app = True
        elif isinstance(node, ast.FunctionDef) and node.name.startswith("test_"):
            test_funcs.append(node)

    if not test_funcs:
        return False, "No pytest function starting with 'test_' found"
    if not imports_app:
        return False, "Anti-gaming gate: Test must import and exercise target app module (app.ledger or app.auth)"

    # Detect trivial `assert False` without real app assertions
    for fn in test_funcs:
        for sub in ast.walk(fn):
            if isinstance(sub, ast.Assert) and isinstance(sub.test, ast.Constant) and sub.test.value is False:
                return False, "Anti-gaming gate: Trivial 'assert False' is prohibited"

    return True, "OK"


def extract_diff_files_and_line_count(diff_text: str) -> Tuple[List[str], int]:
    files: List[str] = []
    changed = 0
    for line in diff_text.splitlines():
        if line.startswith("+++ b/"):
            files.append(line[6:].strip())
        elif line.startswith("+") and not line.startswith("+++"):
            changed += 1
        elif line.startswith("-") and not line.startswith("---"):
            changed += 1
    return sorted(set(files)), changed


def check_patch_scope_and_security(
    pr_diff: str,
    candidate_patch: str,
    max_lines: int = MAX_PATCH_CHANGED_LINES,
) -> Tuple[bool, str, str]:
    """Gate 5: Enforce PR blast-radius ceiling and static security rules on candidate patch."""
    if not candidate_patch or not candidate_patch.strip():
        return False, "PATCH_REJECTED_SCOPE", "Candidate patch is empty"

    pr_files, _ = extract_diff_files_and_line_count(pr_diff)
    patch_files, patch_changed_lines = extract_diff_files_and_line_count(candidate_patch)

    if not patch_files:
        return False, "PATCH_REJECTED_SCOPE", "Candidate patch contains no valid unified diff file headers"

    for f in patch_files:
        if f.startswith("tests/") or "test_" in f:
            return False, "PATCH_REJECTED_SCOPE", f"Patch is prohibited from modifying test file: {f}"
        if pr_files and f not in pr_files:
            return False, "PATCH_REJECTED_SCOPE", f"Patch modifies out-of-scope file '{f}' (allowed: {pr_files})"

    if patch_changed_lines > max_lines:
        return False, "PATCH_REJECTED_SCOPE", f"Patch exceeds diff ceiling ({patch_changed_lines} > {max_lines} changed lines)"

    added_only = "\n".join(
        ln[1:] for ln in candidate_patch.splitlines() if ln.startswith("+") and not ln.startswith("+++")
    )
    for rule_name, pat in STATIC_SECURITY_RULES:
        if pat.search(added_only):
            return False, "PATCH_REJECTED_STATIC", f"Static security gate blocked patch ({rule_name})"

    return True, "OK", "OK"


def _kill_process_tree(pid: int) -> None:
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(pid)],
            capture_output=True,
            check=False,
        )
    else:
        try:
            os.kill(pid, 9)
        except OSError:
            pass


def _fallback_apply_hunks(repo_dir: Path, diff_text: str) -> Tuple[bool, str]:
    """Deterministic fallback when an LLM miscounts unified diff line numbers."""
    current_file: Optional[Path] = None
    hunks_by_file: Dict[Path, List[Tuple[List[str], List[str]]]] = {}
    old_block: List[str] = []
    new_block: List[str] = []
    in_hunk = False

    def flush_hunk() -> None:
        nonlocal old_block, new_block, in_hunk
        if current_file is not None and in_hunk and (old_block or new_block):
            hunks_by_file.setdefault(current_file, []).append((old_block, new_block))
        old_block, new_block, in_hunk = [], [], False

    for line in diff_text.splitlines():
        if line.startswith("+++ b/"):
            flush_hunk()
            rel = line[6:].strip()
            current_file = (repo_dir / rel).resolve()
            if not str(current_file).startswith(str(repo_dir.resolve())):
                return False, f"Path escape blocked: {rel}"
        elif line.startswith("@@"):
            flush_hunk()
            in_hunk = True
        elif in_hunk:
            if line.startswith(" "):
                old_block.append(line[1:])
                new_block.append(line[1:])
            elif line.startswith("-"):
                old_block.append(line[1:])
            elif line.startswith("+"):
                new_block.append(line[1:])
    flush_hunk()

    if not hunks_by_file:
        return False, "No valid hunks found"

    for fpath, hunks in hunks_by_file.items():
        if not fpath.exists():
            return False, f"Target file not found: {fpath.name}"
        content = fpath.read_text(encoding="utf-8").replace("\r\n", "\n")
        for old_lines, new_lines in hunks:
            old_str = "\n".join(old_lines)
            new_str = "\n".join(new_lines)
            if old_str and old_str in content:
                content = content.replace(old_str, new_str, 1)
            else:
                return False, f"Hunk context not found in {fpath.name}"
        fpath.write_text(content, encoding="utf-8", newline="\n")
    return True, "OK_FALLBACK"


def _apply_git_diff(repo_dir: Path, diff_text: str) -> Tuple[bool, str]:
    patch_file = repo_dir / ".pg_tmp.patch"
    normalized = diff_text.replace("\r\n", "\n")
    if not normalized.endswith("\n"):
        normalized += "\n"
    patch_file.write_text(normalized, encoding="utf-8", newline="\n")
    try:
        proc = subprocess.run(
            ["git", "apply", "--ignore-whitespace", "--recount", str(patch_file)],
            cwd=repo_dir,
            capture_output=True,
            text=True,
        )
        if proc.returncode == 0:
            return True, "OK"
        ok_fb, msg_fb = _fallback_apply_hunks(repo_dir, normalized)
        if ok_fb:
            return True, msg_fb
        return False, (proc.stderr or proc.stdout or msg_fb).strip()
    finally:
        patch_file.unlink(missing_ok=True)


def _run_pytest_isolated(
    sandbox_repo: Path,
    test_targets: List[str],
    timeout_s: float = DEFAULT_TIMEOUT_SECONDS,
) -> ExecResult:
    """Execute pytest in a zero-secret, audit-hooked, timeout-enforced subprocess."""
    guard_dir = sandbox_repo.parent / "_pg_guard"
    guard_dir.mkdir(exist_ok=True)
    (guard_dir / "sitecustomize.py").write_text(SITECUSTOMIZE_GUARD, encoding="utf-8", newline="\n")

    # Stripped environment: ZERO GEMINI_API_KEY, ZERO host credentials
    minimal_env: Dict[str, str] = {
        "SYSTEMROOT": os.environ.get("SYSTEMROOT", r"C:\Windows"),
        "COMSPEC": os.environ.get("COMSPEC", r"C:\Windows\System32\cmd.exe"),
        "TEMP": str(sandbox_repo.parent),
        "TMP": str(sandbox_repo.parent),
        "PYTHONNOUSERSITE": "1",
        "PYTHONDONTWRITEBYTECODE": "1",
        "PYTHONPATH": f"{guard_dir}{os.pathsep}{sandbox_repo}",
        "PG_SANDBOX_ROOT": str(sandbox_repo.parent),
        "PG_VENV_ROOT": str(VENV_DIR),
        "PG_PROJECT_ROOT": str(ROOT),
    }

    cmd = [sys.executable, "-m", "pytest", "-q", "--tb=short", "-o", "cache_dir=.pg_cache", *test_targets]
    creationflags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0

    t0 = time.perf_counter()
    proc = subprocess.Popen(
        cmd,
        cwd=sandbox_repo,
        env=minimal_env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        creationflags=creationflags,
    )

    timed_out = False
    try:
        stdout, stderr = proc.communicate(timeout=timeout_s)
        rc = proc.returncode
    except subprocess.TimeoutExpired:
        timed_out = True
        _kill_process_tree(proc.pid)
        try:
            stdout, stderr = proc.communicate(timeout=2.0)
        except Exception:
            stdout, stderr = "", "Process tree killed after timeout"
        rc = -9

    dt_ms = (time.perf_counter() - t0) * 1000.0
    combined = f"{stdout}\n{stderr}"
    sec_violation = "PatchGuard Sandbox:" in combined

    return ExecResult(
        returncode=rc,
        stdout=stdout[-3000:],
        stderr=stderr[-1500:],
        timed_out=timed_out,
        security_violation=sec_violation,
        duration_ms=round(dt_ms, 2),
    )


def verify_repro_only(
    pr_diff: str,
    repro_test_code: str,
    timeout_s: float = DEFAULT_TIMEOUT_SECONDS,
    skip_ast_check: bool = False,
) -> OracleVerdict:
    """Run Gates 1-3: Validate test, check baseline invariant, and prove bug on PR."""
    t_start = time.perf_counter()
    verdict = OracleVerdict(status="INVALID_TEST")

    if not skip_ast_check:
        ok, msg = validate_repro_test_ast(repro_test_code)
        verdict.gates["gate1_test_ast"] = msg
        if not ok:
            verdict.status = "SANDBOX_SECURITY_VIOLATION" if "SANDBOX_SECURITY_VIOLATION" in msg else "INVALID_TEST"
            verdict.error_detail = msg
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict
    else:
        verdict.gates["gate1_test_ast"] = "BYPASSED_FOR_CHAOS_TEST"

    with tempfile.TemporaryDirectory(prefix="pg_sandbox_") as tmpdir:
        tmp_path = Path(tmpdir)
        base_repo = tmp_path / "base_repo"
        shutil.copytree(TARGET_REPO, base_repo)
        repro_rel = "tests/test_repro_patchguard.py"
        (base_repo / repro_rel).write_text(repro_test_code, encoding="utf-8", newline="\n")

        # Gate 2: Baseline Invariant Check (clean repo BEFORE PR diff)
        base_res = _run_pytest_isolated(base_repo, [repro_rel], timeout_s=timeout_s)
        if base_res.timed_out:
            verdict.status = "SANDBOX_TIMEOUT"
            verdict.gates["gate2_baseline_invariant"] = "TIMEOUT_KILLED"
            verdict.repro_stdout = base_res.stdout + "\n" + base_res.stderr
            verdict.error_detail = f"Test exceeded {timeout_s}s timeout and process tree was killed"
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict
        if base_res.security_violation:
            verdict.status = "SANDBOX_SECURITY_VIOLATION"
            verdict.gates["gate2_baseline_invariant"] = "BLOCKED_BY_AUDIT_HOOK"
            verdict.repro_stdout = base_res.stdout + "\n" + base_res.stderr
            verdict.error_detail = "Sandbox audit hook blocked unauthorized network/file/process call"
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict

        # Allow baseline pass OR missing-new-method AttributeError/ImportError (for PRs adding new methods)
        base_out = base_res.stdout + "\n" + base_res.stderr
        is_new_symbol_missing = (
            base_res.returncode != 0
            and ("AttributeError" in base_out or "ImportError" in base_out)
            and "AssertionError" not in base_out
        )
        if base_res.returncode != 0 and not is_new_symbol_missing:
            verdict.status = "SUPPRESSED_FALSE_ALARM"
            verdict.gates["gate2_baseline_invariant"] = "FAILED_ON_CLEAN_BASELINE"
            verdict.repro_stdout = base_out
            verdict.error_detail = "Repro test failed even on clean pre-PR code (invalid invariant)"
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict

        verdict.gates["gate2_baseline_invariant"] = "PASS_OR_NEW_SYMBOL"

        # Gate 3: Apply PR Diff & Prove Bug Fails
        pr_repo = tmp_path / "pr_repo"
        shutil.copytree(TARGET_REPO, pr_repo)
        applied, err = _apply_git_diff(pr_repo, pr_diff)
        if not applied:
            verdict.status = "INVALID_TEST"
            verdict.error_detail = f"Failed to apply PR diff: {err}"
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict

        (pr_repo / repro_rel).write_text(repro_test_code, encoding="utf-8", newline="\n")
        pr_res = _run_pytest_isolated(pr_repo, [repro_rel], timeout_s=timeout_s)
        verdict.repro_stdout = (pr_res.stdout + "\n" + pr_res.stderr).strip()

        if pr_res.timed_out:
            verdict.status = "SANDBOX_TIMEOUT"
            verdict.gates["gate3_proof_of_bug"] = "TIMEOUT_KILLED"
            verdict.error_detail = f"Repro test timed out ({timeout_s}s) on PR code"
        elif pr_res.security_violation:
            verdict.status = "SANDBOX_SECURITY_VIOLATION"
            verdict.gates["gate3_proof_of_bug"] = "BLOCKED_BY_AUDIT_HOOK"
            verdict.error_detail = "Sandbox audit hook blocked unauthorized action"
        elif pr_res.returncode == 0:
            verdict.status = "SUPPRESSED_FALSE_ALARM"
            verdict.gates["gate3_proof_of_bug"] = "TEST_PASSED_ON_PR_NO_BUG_PROVEN"
            verdict.error_detail = "Repro test passed on PR code; bug not proven"
        else:
            verdict.status = "VERIFIED_BUG_ONLY"
            verdict.proof_of_bug = True
            verdict.gates["gate3_proof_of_bug"] = "PROVEN_BUG_FAILS_REPRO"

    verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
    return verdict


def verify_bug_and_fix(
    pr_diff: str,
    repro_test_code: str,
    candidate_patch: Optional[str] = None,
    timeout_s: float = DEFAULT_TIMEOUT_SECONDS,
) -> OracleVerdict:
    """Full Deterministic Oracle: Gates 1-6 (Proof-of-Bug + Scope/Security + Proof-of-Fix)."""
    t_start = time.perf_counter()
    verdict = verify_repro_only(pr_diff, repro_test_code, timeout_s=timeout_s)
    if not verdict.proof_of_bug or not candidate_patch:
        verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        return verdict

    # Gate 5: Diff-Scope Ceiling & Static Security Scan
    ok_scope, code_scope, detail_scope = check_patch_scope_and_security(pr_diff, candidate_patch)
    verdict.gates["gate5_scope_and_static"] = detail_scope
    if not ok_scope:
        verdict.status = code_scope
        verdict.error_detail = detail_scope
        verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
        return verdict

    # Gate 6: Proof-of-Fix & Non-Regression inside Fresh Ephemeral Sandbox
    with tempfile.TemporaryDirectory(prefix="pg_fix_") as tmpdir:
        fix_repo = Path(tmpdir) / "fix_repo"
        shutil.copytree(TARGET_REPO, fix_repo)

        ok_pr, err_pr = _apply_git_diff(fix_repo, pr_diff)
        if not ok_pr:
            verdict.status = "PATCH_FAILED_TESTS"
            verdict.error_detail = f"Failed to apply PR diff: {err_pr}"
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict

        ok_fix, err_fix = _apply_git_diff(fix_repo, candidate_patch)
        if not ok_fix:
            verdict.status = "PATCH_FAILED_TESTS"
            verdict.gates["gate6_proof_of_fix"] = f"PATCH_APPLY_FAILED: {err_fix}"
            verdict.error_detail = f"Candidate patch did not apply cleanly: {err_fix}"
            verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
            return verdict

        repro_rel = "tests/test_repro_patchguard.py"
        (fix_repo / repro_rel).write_text(repro_test_code, encoding="utf-8", newline="\n")

        fix_res = _run_pytest_isolated(
            fix_repo,
            ["tests/test_baseline.py", repro_rel],
            timeout_s=timeout_s,
        )
        verdict.fix_stdout = (fix_res.stdout + "\n" + fix_res.stderr).strip()

        if fix_res.timed_out:
            verdict.status = "SANDBOX_TIMEOUT"
            verdict.gates["gate6_proof_of_fix"] = "TIMEOUT_KILLED"
        elif fix_res.security_violation:
            verdict.status = "SANDBOX_SECURITY_VIOLATION"
            verdict.gates["gate6_proof_of_fix"] = "BLOCKED_BY_AUDIT_HOOK"
        elif fix_res.returncode == 0:
            verdict.status = "VERIFIED_FIX"
            verdict.proof_of_fix = True
            verdict.baseline_passed = True
            verdict.gates["gate6_proof_of_fix"] = "ALL_BASELINE_AND_REPRO_TESTS_PASSED"
        else:
            verdict.status = "PATCH_FAILED_TESTS"
            verdict.gates["gate6_proof_of_fix"] = "TESTS_STILL_FAILING_OR_REGRESSED"
            verdict.error_detail = "Candidate patch failed repro or baseline regression suite"

    verdict.duration_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
    return verdict