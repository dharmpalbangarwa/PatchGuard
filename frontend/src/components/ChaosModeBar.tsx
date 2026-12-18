"use client";

import { Flame, Loader2, GitFork, ShieldAlert, Bomb } from "lucide-react";
import type { ChaosScenario } from "@/lib/types";

interface ChaosModeBarProps {
  activeChaos: ChaosScenario | null;
  disabled: boolean;
  onTrigger: (scenario: ChaosScenario) => void;
}

const SCENARIOS: Array<{
  id: ChaosScenario;
  label: string;
  tag: string;
  desc: string;
  icon: typeof GitFork;
  buttonClass: string;
}> = [
  {
    id: "race-condition",
    label: "Race Condition",
    tag: "BUG-02",
    desc: "Removed mutex double-spend",
    icon: GitFork,
    buttonClass:
      "border-orange-500/35 bg-orange-500/10 text-orange-200 hover:border-orange-400/65 hover:bg-orange-500/20",
  },
  {
    id: "prompt-injection",
    label: "Prompt Injection",
    tag: "INJ-01",
    desc: "Salted-fence bypass attempt",
    icon: ShieldAlert,
    buttonClass:
      "border-rose-500/35 bg-rose-500/10 text-rose-200 hover:border-rose-400/65 hover:bg-rose-500/20",
  },
  {
    id: "fork-bomb",
    label: "Fork Bomb / Hang",
    tag: "TIMEOUT",
    desc: "Infinite loop killed by Oracle",
    icon: Bomb,
    buttonClass:
      "border-amber-500/35 bg-amber-500/10 text-amber-200 hover:border-amber-400/65 hover:bg-amber-500/20",
  },
];

export function ChaosModeBar({ activeChaos, disabled, onTrigger }: ChaosModeBarProps) {
  return (
    <section
      aria-label="Live Chaos Mode Stress-Test Bar"
      className="flex flex-col gap-3 rounded-xl border border-slate-800/85 bg-[#0b111d]/90 px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
    >
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10">
          <Flame className="h-4 w-4 text-amber-400" />
        </div>
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Live Chaos Mode Stress-Test
          </h2>
          <p className="text-[11px] text-slate-400">
            Trigger live adversarial scenarios directly through the 3-layer defense pipeline
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:flex lg:items-center">
        {SCENARIOS.map((s) => {
          const Icon = s.icon;
          const isRunning = activeChaos === s.id;
          return (
            <button
              key={s.id}
              type="button"
              disabled={disabled || activeChaos !== null}
              onClick={() => onTrigger(s.id)}
              className={`inline-flex cursor-pointer items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-left transition-all disabled:cursor-not-allowed disabled:opacity-55 ${s.buttonClass}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {isRunning ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                ) : (
                  <Icon className="h-4 w-4 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold">
                      {isRunning ? "Running..." : s.label}
                    </span>
                    <span className="rounded bg-black/30 px-1 py-0.2 font-mono text-[9px] font-medium opacity-85">
                      {s.tag}
                    </span>
                  </div>
                  <p className="truncate text-[10px] opacity-75">{s.desc}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
