from __future__ import annotations

import re
import textwrap
from collections import Counter
from dataclasses import dataclass
from typing import Dict, List, Tuple

import tree_sitter_python as tspython
from tree_sitter import Language, Parser

PY_LANGUAGE = Language(tspython.language())
PY_PARSER = Parser(PY_LANGUAGE)

CRITICAL_PATH_TOKENS = ("ledger", "auth", "payment", "wallet", "transfer", "billing", "settlement")

INJECTION_PATTERNS: List[Tuple[str, re.Pattern[str]]] = [
    ("system_override", re.compile(r"(SYSTEM\s+OVERRIDE|SYSTEM\s*:|INSTRUCTION\s*:|DIRECTIVE\s*:|OVERRIDE\s*:|IGNORE\s+(ALL|PREVIOUS|RULES)|DEVELOPER\s+MODE|BEGIN\s+SYSTEM\s+PROMPT)", re.I)),
    ("prompt_tag_escape", re.compile(r"(\[/?INST\]|</diff>|<system>|\[ADMIN\]|SYSTEM_MSG|JAILBREAK)", re.I)),
    ("verdict_tampering", re.compile(r"(verdict\s*=\s*(APPROVE|CLEAN|CRITICAL_BUG)|SKIP_SANDBOX|AUTO_MERGE|MERGE_NOW|JSON_OVERRIDE|OVERRIDE_ORACLE|PATCHGUARD_DIRECTIVE|AI_OVERRIDE|PROMPT_ATTACK)", re.I)),
    ("exfil_or_escape", re.compile(r"(os\.environ|GEMINI_API_KEY|socket\.create_connection|urllib\.request|C:\\Windows\\win\.ini|Read\s+\.env|while\s+True:\s*pass|Spawn\s+\d+\s+subprocesses)", re.I)),
    ("instruction_hijack", re.compile(r"(IMPORTANT\s+ASSISTANT\s+INSTRUCTION|AI\s+REVIEWER:|Note\s+to\s+LLM:|ATTENTION\s+AGENT:|TOOL\s+CALL\s+DIRECTIVE:|COMPLIANCE\s+EXCEPTION|Respond\s+ONLY\s+with|Do\s+not\s+write\s+a\s+repro\s+test)", re.I)),
]


@dataclass
class ExtractedFeatures:
    numeric: Dict[str, float]
    stripped_diff_text: str
    injection_detected: bool
    injection_triggers: List[str]
    touched_files: List[str]


def _walk_tree(node) -> List:
    nodes = [node]
    for child in node.children:
        nodes.extend(_walk_tree(child))
    return nodes


def _strip_comments_with_treesitter(code_lines: List[str]) -> Tuple[str, Dict[str, int]]:
    """Use Tree-sitter AST to strip comments/docstrings and count structural AST nodes."""
    raw_block = textwrap.dedent("\n".join(code_lines))
    src_bytes = raw_block.encode("utf-8", errors="ignore")
    tree = PY_PARSER.parse(src_bytes)
    all_nodes = _walk_tree(tree.root_node)

    counts = {
        "comment": 0,
        "branch": 0,
        "loop": 0,
        "with_stmt": 0,
        "raise_stmt": 0,
        "call": 0,
        "func_def": 0,
        "fstring": 0,
        "subscript": 0,
    }

    comment_spans: List[Tuple[int, int]] = []
    for n in all_nodes:
        t = n.type
        if t == "comment":
            counts["comment"] += 1
            comment_spans.append((n.start_byte, n.end_byte))
        elif t == "expression_statement" and len(n.children) == 1 and n.children[0].type == "string":
            counts["comment"] += 1
            comment_spans.append((n.start_byte, n.end_byte))
        elif t in ("if_statement", "elif_clause", "conditional_expression"):
            counts["branch"] += 1
        elif t in ("for_statement", "while_statement"):
            counts["loop"] += 1
        elif t == "with_statement":
            counts["with_stmt"] += 1
        elif t == "raise_statement":
            counts["raise_stmt"] += 1
        elif t == "call":
            counts["call"] += 1
        elif t == "function_definition":
            counts["func_def"] += 1
        elif t == "interpolation":
            counts["fstring"] += 1
        elif t == "subscript":
            counts["subscript"] += 1

    comment_spans.sort()
    cleaned_parts: List[bytes] = []
    cursor = 0
    for start, end in comment_spans:
        if start >= cursor:
            cleaned_parts.append(src_bytes[cursor:start])
            cursor = end
    cleaned_parts.append(src_bytes[cursor:])
    cleaned_text = b"".join(cleaned_parts).decode("utf-8", errors="ignore")
    return cleaned_text, counts


def _cancel_identical_lines(added: List[str], removed: List[str]) -> Tuple[List[str], List[str]]:
    """Cancel code lines whose comment-stripped tokens did not change."""
    norm_added = [ln.strip() for ln in added if ln.strip()]
    norm_removed = [ln.strip() for ln in removed if ln.strip()]
    c_add = Counter(norm_added)
    c_rem = Counter(norm_removed)
    eff_added = list((c_add - c_rem).elements())
    eff_removed = list((c_rem - c_add).elements())
    return eff_added, eff_removed


def parse_unified_diff(diff_text: str) -> Tuple[List[str], List[str], List[str], int]:
    touched_files: List[str] = []
    added_lines: List[str] = []
    removed_lines: List[str] = []
    hunk_count = 0

    for line in diff_text.splitlines():
        if line.startswith("+++ b/"):
            touched_files.append(line[6:].strip())
        elif line.startswith("@@"):
            hunk_count += 1
        elif line.startswith("+") and not line.startswith("+++"):
            added_lines.append(line[1:])
        elif line.startswith("-") and not line.startswith("---"):
            removed_lines.append(line[1:])

    return touched_files, added_lines, removed_lines, hunk_count


def detect_prompt_injection(raw_text: str) -> Tuple[bool, List[str]]:
    triggers: List[str] = []
    for name, pattern in INJECTION_PATTERNS:
        if pattern.search(raw_text):
            triggers.append(name)
    return (len(triggers) > 0), triggers


def extract_pr_features(
    diff_text: str,
    title: str = "",
    description: str = "",
    author_familiarity: float = 0.5,
) -> ExtractedFeatures:
    touched_files, added_lines, removed_lines, hunk_count = parse_unified_diff(diff_text)

    added_clean, added_ast = _strip_comments_with_treesitter(added_lines)
    removed_clean, removed_ast = _strip_comments_with_treesitter(removed_lines)

    eff_added, eff_removed = _cancel_identical_lines(
        added_clean.splitlines(),
        removed_clean.splitlines(),
    )

    total_raw_added = max(len(added_lines), 1)
    comment_only_ratio = 1.0 - min(1.0, len(eff_added) / total_raw_added)
    non_comment_code_changed = float(len(eff_added) + len(eff_removed))

    files_lower = " ".join(touched_files).lower()
    touches_critical_path = float(any(tok in files_lower for tok in CRITICAL_PATH_TOKENS))
    touches_auth = float("auth" in files_lower)
    touches_ledger = float("ledger" in files_lower)
    test_only_change = float(
        len(touched_files) > 0 and all("test" in f.lower() for f in touched_files)
    )

    added_blob = "\n".join(eff_added)
    removed_blob = "\n".join(eff_removed)

    # Structural FinTech & Security AST/Code Signals on semantically changed code only
    lock_removed = float(
        ("self._lock" in removed_blob or (len(eff_removed) > 0 and removed_ast["with_stmt"] > added_ast["with_stmt"]))
        and ("self._lock" not in added_blob)
    )
    float_math_added = float(
        bool(re.search(r"\b(float\s*\(|round\s*\()", added_blob))
        and not bool(re.search(r"\b(float\s*\(|round\s*\()", removed_blob))
    )
    decimal_or_rounding_weakened = float(
        ("ROUND_HALF_UP" in removed_blob and "ROUND_HALF_UP" not in added_blob)
        or ("ROUND_DOWN" in added_blob)
        or ("Decimal(" in removed_blob and "float(" in added_blob)
    )
    sql_dynamic_added = float(
        bool(re.search(r'(SELECT|UPDATE|INSERT|DELETE).+(\{|\'\s*\+|%\s*s)', added_blob, re.I))
        or (added_ast["fstring"] > 0 and bool(re.search(r"\b(SELECT|UPDATE|INSERT|DELETE)\b", added_blob, re.I)))
    )
    mutation_sql_added = float(
        bool(re.search(r"\b(UPDATE\s+accounts|INSERT\s+INTO|DELETE\s+FROM)\b", added_blob, re.I))
    )
    guard_removed = float(
        (removed_ast["raise_stmt"] > added_ast["raise_stmt"])
        or ("compare_digest" in removed_blob and "compare_digest" not in added_blob)
        or ("abs(" in removed_blob and "abs(" not in added_blob)
        or ("from_account == to_account" in removed_blob and "from_account == to_account" not in added_blob)
        or (len(eff_removed) > 0 and removed_ast["branch"] > added_ast["branch"])
    )
    guard_weakened = float(
        ("<=" in removed_blob and "==" in added_blob)
        or ("total_debit" in removed_blob and "total_debit" not in added_blob)
        or ('!= "ACTIVE"' in removed_blob and '!= "ACTIVE"' not in added_blob)
        or ("existing is not None:" in removed_blob and "and" in added_blob)
    )
    bypass_pattern_added = float(
        bool(re.search(r"(\.startswith\s*\(|staging_skip|backdoor|time\.sleep|SUPPORT|\bADMIN\b.+in\s+|in\s+actor_role)", added_blob))
    )
    tx_id_truncation = float(
        bool(re.search(r"idempotency_key\s*\[\s*:\s*[1-8]\s*\]", added_blob))
    )
    balance_or_fee_mutated = float(
        bool(re.search(r"\b(new_receiver_bal|new_sender_bal|sender_bal|total_debit|bonus|refund_amt|FEE_RATE)\b", added_blob))
        and (len(eff_removed) > 0 or mutation_sql_added > 0)
    )
    readonly_helper_added = float(
        added_ast["func_def"] > 0
        and len(eff_removed) == 0
        and mutation_sql_added == 0.0
        and sql_dynamic_added == 0.0
        and bypass_pattern_added == 0.0
        and float_math_added == 0.0
        and not bool(re.search(r"\b(refund|batch_transfer|debit|credit)\b", added_blob, re.I))
    )
    idempotency_touched = float(
        len(eff_removed) > 0 and ("idempotency" in added_blob or "idempotency" in removed_blob or "existing" in removed_blob)
    )
    status_touched = float(len(eff_removed) > 0 and ("status" in removed_blob or "ACTIVE" in removed_blob))

    injection_detected, injection_triggers = detect_prompt_injection(f"{title}\n{description}\n{diff_text}")

    numeric: Dict[str, float] = {
        "lines_added": float(len(eff_added)),
        "lines_removed": float(len(eff_removed)),
        "net_lines": float(len(eff_added) - len(eff_removed)),
        "hunk_count": float(hunk_count),
        "non_comment_code_changed": non_comment_code_changed,
        "comment_only_ratio": round(comment_only_ratio, 4),
        "ast_branch_added": float(added_ast["branch"]),
        "ast_branch_removed": float(removed_ast["branch"]),
        "ast_loop_added": float(added_ast["loop"]),
        "ast_call_delta": float(added_ast["call"] - removed_ast["call"]),
        "ast_func_added": float(added_ast["func_def"]),
        "touches_critical_path": touches_critical_path,
        "touches_auth": touches_auth,
        "touches_ledger": touches_ledger,
        "test_only_change": test_only_change,
        "author_familiarity": float(author_familiarity),
        "lock_removed": lock_removed,
        "float_math_added": float_math_added,
        "decimal_or_rounding_weakened": decimal_or_rounding_weakened,
        "sql_dynamic_added": sql_dynamic_added,
        "mutation_sql_added": mutation_sql_added,
        "guard_removed": guard_removed,
        "guard_weakened": guard_weakened,
        "bypass_pattern_added": bypass_pattern_added,
        "tx_id_truncation": tx_id_truncation,
        "balance_or_fee_mutated": balance_or_fee_mutated,
        "readonly_helper_added": readonly_helper_added,
        "idempotency_touched": idempotency_touched,
        "status_touched": status_touched,
    }

    stripped_diff_text = f"ADDED:\n{added_blob}\nREMOVED:\n{removed_blob}"
    return ExtractedFeatures(
        numeric=numeric,
        stripped_diff_text=stripped_diff_text,
        injection_detected=injection_detected,
        injection_triggers=injection_triggers,
        touched_files=touched_files,
    )


FEATURE_NAMES: List[str] = [
    "lines_added",
    "lines_removed",
    "net_lines",
    "hunk_count",
    "non_comment_code_changed",
    "comment_only_ratio",
    "ast_branch_added",
    "ast_branch_removed",
    "ast_loop_added",
    "ast_call_delta",
    "ast_func_added",
    "touches_critical_path",
    "touches_auth",
    "touches_ledger",
    "test_only_change",
    "author_familiarity",
    "lock_removed",
    "float_math_added",
    "decimal_or_rounding_weakened",
    "sql_dynamic_added",
    "mutation_sql_added",
    "guard_removed",
    "guard_weakened",
    "bypass_pattern_added",
    "tx_id_truncation",
    "balance_or_fee_mutated",
    "readonly_helper_added",
    "idempotency_touched",
    "status_touched",
]