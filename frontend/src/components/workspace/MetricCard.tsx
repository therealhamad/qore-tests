/**
 * Compact metric panel. Values are passed in pre-computed from real data —
 * this component never invents or derives numbers.
 */
export function MetricCard({
  label,
  value,
  hint,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "neutral" | "accent" | "warning" | "danger";
}) {
  return (
    <div
      className={[
        "border bg-surface px-4 py-3.5",
        tone === "accent" ? "border-line-strong shadow-hard-sm" : "border-line",
      ].join(" ")}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        {label}
      </p>
      <p
        className={[
          "mt-1.5 text-[26px] font-semibold leading-none tracking-tight",
          tone === "warning"
            ? "text-warning"
            : tone === "danger"
              ? "text-danger"
              : "text-ink",
        ].join(" ")}
      >
        {value}
      </p>
      {hint && <p className="mt-1 text-[11px] leading-snug text-ink-secondary">{hint}</p>}
    </div>
  );
}
