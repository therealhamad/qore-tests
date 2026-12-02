"use client";

import { ChevronDown } from "lucide-react";
import type { ChangeEvent } from "react";

/**
 * The workspace's single select control: native <select> semantics (keyboard,
 * screen-reader and mobile-picker behaviour stay native) with one consistent
 * chrome — matching height, border and chevron everywhere.
 */
export function Select({
  label,
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  label: string;
  value: string;
  onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div className={["relative", className ?? ""].join(" ")}>
      <select
        aria-label={label}
        value={value}
        onChange={onChange}
        disabled={disabled}
        className="h-[38px] w-full appearance-none border border-line bg-surface pl-2.5 pr-8 text-[12.5px] text-ink transition-colors focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:text-ink-faint"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-faint"
        aria-hidden
      />
    </div>
  );
}
