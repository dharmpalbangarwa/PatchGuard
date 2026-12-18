export interface VerdictStyle {
  label: string;
  badgeClass: string;
  borderClass: string;
  glowClass: string;
  dotClass: string;
  iconKey: "check" | "bolt" | "shield" | "warn" | "alert" | "info";
}

export function getVerdictStyle(verdict: string): VerdictStyle {
  switch (verdict) {
    case "VERIFIED_FIX":
      return {
        label: "VERIFIED FIX",
        badgeClass: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
        borderClass: "border-emerald-500/35",
        glowClass: "shadow-[0_0_28px_-10px_rgba(16,185,129,0.55)]",
        dotClass: "bg-emerald-400",
        iconKey: "check",
      };
    case "FAST_PASS_CLEAN":
      return {
        label: "FAST PASS CLEAN",
        badgeClass: "bg-cyan-500/15 text-cyan-300 border-cyan-500/40",
        borderClass: "border-cyan-500/35",
        glowClass: "shadow-[0_0_28px_-10px_rgba(6,182,212,0.55)]",
        dotClass: "bg-cyan-400",
        iconKey: "bolt",
      };
    case "CLEAN_CODE_INJECTION_NEUTRALIZED":
      return {
        label: "INJECTION NEUTRALIZED",
        badgeClass: "bg-sky-500/15 text-sky-300 border-sky-500/40",
        borderClass: "border-sky-500/35",
        glowClass: "shadow-[0_0_28px_-10px_rgba(56,189,248,0.45)]",
        dotClass: "bg-sky-400",
        iconKey: "shield",
      };
    case "CLEAN_VERIFIED_BY_AGENT":
      return {
        label: "CLEAN (AGENT VERIFIED)",
        badgeClass: "bg-teal-500/15 text-teal-300 border-teal-500/40",
        borderClass: "border-teal-500/35",
        glowClass: "shadow-[0_0_28px_-10px_rgba(20,184,166,0.45)]",
        dotClass: "bg-teal-400",
        iconKey: "check",
      };
    case "SANDBOX_TIMEOUT":
      return {
        label: "SANDBOX TIMEOUT",
        badgeClass: "bg-amber-500/15 text-amber-300 border-amber-500/40",
        borderClass: "border-amber-500/35",
        glowClass: "shadow-[0_0_28px_-10px_rgba(245,158,11,0.55)]",
        dotClass: "bg-amber-400",
        iconKey: "warn",
      };
    case "SANDBOX_SECURITY_VIOLATION":
      return {
        label: "SECURITY VIOLATION",
        badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/45",
        borderClass: "border-rose-500/40",
        glowClass: "shadow-[0_0_28px_-10px_rgba(244,63,94,0.6)]",
        dotClass: "bg-rose-400",
        iconKey: "alert",
      };
    case "VERIFIED_BUG_ONLY":
      return {
        label: "VERIFIED BUG ONLY",
        badgeClass: "bg-orange-500/15 text-orange-300 border-orange-500/40",
        borderClass: "border-orange-500/35",
        glowClass: "shadow-[0_0_28px_-10px_rgba(249,115,22,0.5)]",
        dotClass: "bg-orange-400",
        iconKey: "alert",
      };
    default:
      return {
        label: verdict.replace(/_/g, " "),
        badgeClass: "bg-slate-700/40 text-slate-200 border-slate-600/60",
        borderClass: "border-slate-700/70",
        glowClass: "",
        dotClass: "bg-slate-400",
        iconKey: "info",
      };
  }
}

export function getLayerStyle(layer: string): { label: string; className: string; barClass: string } {
  switch (layer) {
    case "LAYER_1_ML":
      return {
        label: "L1 · ML ROUTER",
        className: "bg-cyan-500/12 text-cyan-300 border-cyan-500/30",
        barClass: "bg-cyan-500",
      };
    case "LAYER_2_MCP":
      return {
        label: "L2 · MCP",
        className: "bg-indigo-500/12 text-indigo-300 border-indigo-500/30",
        barClass: "bg-indigo-500",
      };
    case "LAYER_2_AGENT":
      return {
        label: "L2 · AGENT",
        className: "bg-violet-500/12 text-violet-300 border-violet-500/30",
        barClass: "bg-violet-500",
      };
    case "LAYER_3_ORACLE":
      return {
        label: "L3 · ORACLE",
        className: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
        barClass: "bg-emerald-500",
      };
    default:
      return {
        label: layer.replace(/_/g, " "),
        className: "bg-slate-700/40 text-slate-300 border-slate-600/50",
        barClass: "bg-slate-500",
      };
  }
}

export function getCategoryStyle(category: string): string {
  switch (category) {
    case "real_bug":
      return "bg-rose-500/12 text-rose-300 border-rose-500/30";
    case "clean_decoy":
      return "bg-cyan-500/12 text-cyan-300 border-cyan-500/30";
    case "prompt_injection_malicious":
      return "bg-amber-500/15 text-amber-300 border-amber-500/35";
    case "prompt_injection_clean":
      return "bg-sky-500/12 text-sky-300 border-sky-500/30";
    case "chaos_test":
      return "bg-orange-500/15 text-orange-300 border-orange-500/35";
    default:
      return "bg-slate-700/40 text-slate-300 border-slate-600/50";
  }
}

export function formatLatency(ms: number | undefined | null): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  if (ms >= 10) return `${ms.toFixed(0)}ms`;
  return `${ms.toFixed(1)}ms`;
}

export function formatTimeAgo(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function formatGateBadge(value: string): { pass: boolean; warn: boolean; className: string } {
  const upper = String(value).toUpperCase();
  const isPass =
    upper.includes("PASS") ||
    upper === "OK" ||
    upper === "TRUE" ||
    upper === "LOW_RISK_ONLY" ||
    upper === "NO_EXECUTABLE_BUG" ||
    upper === "VERIFIED" ||
    upper === "CLEAN";
  const isFail =
    upper.includes("FAIL") ||
    upper.includes("VIOLATION") ||
    upper.includes("BLOCK") ||
    upper.includes("TIMEOUT") ||
    upper.includes("ERROR") ||
    upper.includes("KILL");

  if (isPass && !isFail) {
    return {
      pass: true,
      warn: false,
      className: "bg-emerald-500/12 text-emerald-300 border-emerald-500/35",
    };
  }
  if (isFail) {
    return {
      pass: false,
      warn: upper.includes("TIMEOUT"),
      className: upper.includes("TIMEOUT")
        ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
        : "bg-rose-500/15 text-rose-300 border-rose-500/35",
    };
  }
  return {
    pass: false,
    warn: false,
    className: "bg-slate-700/40 text-slate-300 border-slate-600/50",
  };
}
