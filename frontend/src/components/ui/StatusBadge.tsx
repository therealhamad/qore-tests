import type { AgreementStateName } from "@/lib/types";

const STYLES: Record<
  AgreementStateName | "unknown",
  { label: string; className: string }
> = {
  Draft: {
    label: "Draft",
    className: "border-line bg-surface text-ink-secondary",
  },
  PendingApprovals: {
    label: "Pending approvals",
    className: "border-warning/40 bg-warning-surface text-warning",
  },
  Active: {
    label: "Active",
    className: "border-accent-deep bg-accent text-ink",
  },
  Disputed: {
    label: "Disputed",
    className: "border-danger/40 bg-danger-surface text-danger",
  },
  Completed: {
    label: "Completed",
    className: "border-line-strong bg-ink text-white",
  },
  unknown: {
    label: "Unknown",
    className: "border-line bg-surface text-ink-secondary",
  },
};

export function StatusBadge({
  state,
  size = "md",
}: {
  state: AgreementStateName | string;
  size?: "sm" | "md";
}) {
  const style = STYLES[state as AgreementStateName] ?? STYLES.unknown;
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 whitespace-nowrap border font-medium uppercase tracking-[0.08em]",
        size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]",
        style.className,
      ].join(" ")}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" aria-hidden />
      {style.label}
    </span>
  );
}
