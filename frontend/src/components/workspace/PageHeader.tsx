import Link from "next/link";

/**
 * Shared page header: kicker + editorial title + description + optional aside
 * and primary action. Consistent across all workspace routes.
 */
export function PageHeader({
  kicker,
  title,
  description,
  action,
  aside,
}: {
  kicker: string;
  title: string;
  description?: string;
  action?: { label: string; href: string; icon?: React.ReactNode };
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-6 lg:px-8">
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
          {kicker}
        </p>
        <h1 className="mt-0.5 text-[24px] font-semibold tracking-tight text-ink">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-ink-secondary">
            {description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {aside}
        {action && (
          <Link
            href={action.href}
            className="btn-hard inline-flex items-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-white"
          >
            {action.icon}
            {action.label}
          </Link>
        )}
      </div>
    </div>
  );
}
