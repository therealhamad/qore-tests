"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FileSignature,
  Inbox,
  Users,
  Activity,
  ShieldCheck,
  Settings,
  Hexagon,
  X,
} from "lucide-react";
import { useIdentity } from "@/lib/client/identity";
import { useNetwork } from "@/lib/client/use-network";
import { usePreferences } from "@/lib/client/preferences";
import { shortAddress } from "@/lib/format";
import { titleCase } from "@/lib/format";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  /** Placeholder items are visibly marked until their phase is built. */
  placeholder?: boolean;
}

const WORKSPACE: NavItem[] = [
  { label: "Overview", href: "/app", icon: LayoutDashboard },
  { label: "Agreements", href: "/app/agreements", icon: FileSignature },
  { label: "Approvals & Inbox", href: "/app/approvals", icon: Inbox },
  { label: "Participants", href: "/app/participants", icon: Users },
];

const SYSTEM: NavItem[] = [
  { label: "Activity", href: "/app/activity", icon: Activity },
  { label: "Network & Security", href: "/app/network", icon: ShieldCheck },
  { label: "Settings", href: "/app/settings", icon: Settings },
];

function NavSection({
  title,
  items,
  pathname,
  onNavigate,
}: {
  title: string;
  items: NavItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="px-3">
      <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
        {title}
      </p>
      <ul className="space-y-0.5">
        {items.map((item) => {
          const active =
            item.href === "/app"
              ? pathname === "/app"
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={[
                  "group flex items-center gap-2.5 rounded-sm px-2.5 py-2 text-[13.5px] transition-colors",
                  active
                    ? "bg-ink text-white font-medium"
                    : "text-ink-secondary hover:bg-white hover:text-ink",
                ].join(" ")}
              >
                <Icon
                  className={["h-4 w-4 shrink-0", active ? "text-accent" : ""].join(" ")}
                  strokeWidth={active ? 2.2 : 1.8}
                />
                <span className="flex-1">{item.label}</span>
                {item.placeholder && !active && (
                  <span className="rounded-[2px] border border-line px-1 py-px text-[9px] font-medium uppercase tracking-wider text-ink-faint">
                    soon
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function AppSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const { connected, address } = useIdentity();
  const { network } = useNetwork();
  const { prefs } = usePreferences();
  const brandHref =
    prefs.defaultLanding === "agreements"
      ? "/app/agreements"
      : prefs.defaultLanding === "approvals"
        ? "/app/approvals"
        : "/app";

  return (
    <div className="flex h-full flex-col bg-canvas">
      {/* Workspace identity */}
      <div className="border-b border-line px-5 py-5">
        <Link href={brandHref} className="flex items-center gap-2.5" onClick={onNavigate}>
          <span className="panel-hard flex h-8 w-8 items-center justify-center bg-accent">
            <Hexagon className="h-4.5 w-4.5 text-ink" strokeWidth={2.4} />
          </span>
          <span>
            <span className="block text-[15px] font-semibold leading-tight tracking-tight text-ink">
              {prefs.displayName ? prefs.displayName : "Qord"}
            </span>
            <span className="block text-[11px] leading-tight text-ink-secondary">
              {prefs.displayName ? "Coordination Workspace" : "Agreement workspace"}
            </span>
          </span>
        </Link>
      </div>

      <nav className="flex-1 space-y-7 overflow-y-auto py-6" aria-label="Workspace">
        <NavSection title="Workspace" items={WORKSPACE} pathname={pathname} onNavigate={onNavigate} />
        <NavSection title="System" items={SYSTEM} pathname={pathname} onNavigate={onNavigate} />
      </nav>

      {/* Connected participant + network */}
      <div className="border-t border-line px-4 py-4">
        {connected ? (
          <div className="mb-3 rounded-sm border border-line bg-surface px-3 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Connected participant
              <span className="ml-1.5 border border-line bg-canvas px-1 py-px text-[8.5px] tracking-wider text-ink-secondary">
                demo
              </span>
            </p>
            <p className="mt-1 text-[13px] font-medium text-ink">
              {connected.displayName ?? titleCase(connected.role)}
            </p>
            <p className="font-mono text-[11px] text-ink-secondary">
              {address ? shortAddress(address) : ""}
            </p>
          </div>
        ) : (
          <div className="mb-3 rounded-sm border border-dashed border-line px-3 py-2.5">
            <p className="text-[13px] text-ink-secondary">No participant connected</p>
          </div>
        )}
        <div className="flex items-center gap-2 px-1">
          <span
            className={[
              "h-1.5 w-1.5 rounded-full",
              network?.reachable ? "bg-accent-deep" : "bg-danger",
            ].join(" ")}
            aria-hidden
          />
          <span className="text-[11.5px] text-ink-secondary">
            {network ? `${network.chainName} · ${network.chainId}` : "connecting…"}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Responsive wrapper: fixed sidebar on desktop, slide-over on mobile. */
export function SidebarShell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] border-r border-line lg:block">
        <AppSidebar />
      </aside>

      {/* Mobile top bar with menu trigger */}
      <div className="sticky top-0 z-40 flex items-center justify-between border-b border-line bg-canvas px-4 py-3 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          aria-expanded={open}
          className="btn-hard flex items-center gap-2 bg-surface px-3 py-1.5 text-[13px] font-medium text-ink"
        >
          <Hexagon className="h-4 w-4" strokeWidth={2.4} />
          Menu
        </button>
        <span className="hidden text-[12px] text-ink-secondary sm:inline">Qord</span>
      </div>

      {/* Mobile slide-over */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <button
            aria-label="Close navigation"
            className="absolute inset-0 bg-ink/40"
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[280px] border-r-2 border-line-strong bg-canvas">
            <button
              aria-label="Close navigation"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-4 p-1 text-ink-secondary hover:text-ink"
            >
              <X className="h-5 w-5" />
            </button>
            <AppSidebar onNavigate={() => setOpen(false)} />
          </div>
        </div>
      )}

      <div className="lg:pl-[248px]">{children}</div>
    </div>
  );
}
