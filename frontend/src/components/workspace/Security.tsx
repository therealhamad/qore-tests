"use client";

import { useState } from "react";
import { Check, X, Minus, HelpCircle, ChevronDown, AlertTriangle } from "lucide-react";
import type { CheckState } from "@/lib/shared/security";

/** Status pill for a real check result — never hardcoded green. */
export function CheckPill({ state, label }: { state: CheckState; label?: string }) {
  const style: Record<CheckState, string> = {
    pass: "border-accent-deep bg-accent/50 text-ink",
    fail: "border-danger/40 bg-danger-surface text-danger",
    warn: "border-warning/40 bg-warning-surface text-warning",
    unknown: "border-line bg-canvas text-ink-faint",
  };
  const icon = checkIcon(state);
  return (
    <span
      className={[
        "inline-flex items-center gap-1 whitespace-nowrap border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider",
        style[state],
      ].join(" ")}
    >
      {icon}
      {label ?? stateLabel(state)}
    </span>
  );
}

function checkIcon(state: CheckState): React.ReactNode {
  switch (state) {
    case "pass":
      return <Check className="h-3 w-3" strokeWidth={3} aria-hidden />;
    case "fail":
      return <X className="h-3 w-3" strokeWidth={3} aria-hidden />;
    case "warn":
      return <AlertTriangle className="h-3 w-3" strokeWidth={2.2} aria-hidden />;
    default:
      return <Minus className="h-3 w-3" strokeWidth={2.4} aria-hidden />;
  }
}

export function stateLabel(state: CheckState): string {
  switch (state) {
    case "pass":
      return "Verified";
    case "fail":
      return "Failed";
    case "warn":
      return "Attention";
    default:
      return "Not checked";
  }
}

/** One row of the security summary. */
export function SecurityCheckRow({ check }: { check: { label: string; state: CheckState; detail: string } }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium text-ink">{check.label}</p>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-secondary">{check.detail}</p>
      </div>
      <CheckPill state={check.state} />
    </div>
  );
}

/** Compact expandable technical explanation. */
export function InfoDisclosure({
  question,
  children,
  defaultOpen = false,
}: {
  question: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-line bg-canvas">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left"
      >
        <span className="flex items-center gap-2 text-[12.5px] font-medium text-ink">
          <HelpCircle className="h-3.5 w-3.5 shrink-0 text-ink-faint" strokeWidth={1.8} aria-hidden />
          {question}
        </span>
        <ChevronDown
          className={["h-4 w-4 shrink-0 text-ink-faint transition-transform", open ? "rotate-180" : ""].join(" ")}
          strokeWidth={2}
          aria-hidden
        />
      </button>
      {open && (
        <div className="border-t border-line px-3.5 py-3 text-[12px] leading-relaxed text-ink-secondary">
          {children}
        </div>
      )}
    </div>
  );
}
