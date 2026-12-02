"use client";

import Link from "next/link";
import { ChevronRight, Check, Copy } from "lucide-react";
import { useState } from "react";

export interface Crumb {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-[12.5px]">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          <span key={i} className="flex min-w-0 items-center gap-1">
            {i > 0 && (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
            )}
            {item.href && !last ? (
              <Link
                href={item.href}
                className="truncate text-ink-secondary transition-colors hover:text-ink"
              >
                {item.label}
              </Link>
            ) : (
              <span
                className={["truncate", last ? "font-medium text-ink" : "text-ink-secondary"].join(" ")}
                aria-current={last ? "page" : undefined}
              >
                {item.label}
              </span>
            )}
          </span>
        );
      })}
    </nav>
  );
}

export function CopyButton({
  value,
  label,
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label ?? `Copy ${value}`}
      title={label ?? "Copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1400);
        } catch {
          // clipboard unavailable — do nothing
        }
      }}
      className={[
        "inline-flex h-6 w-6 items-center justify-center rounded-[3px] border border-line bg-surface text-ink-secondary transition-colors hover:border-ink hover:text-ink",
        className ?? "",
      ].join(" ")}
    >
      {copied ? (
        <Check className="h-3 w-3 text-accent-deep" strokeWidth={2.5} />
      ) : (
        <Copy className="h-3 w-3" strokeWidth={1.8} />
      )}
    </button>
  );
}
