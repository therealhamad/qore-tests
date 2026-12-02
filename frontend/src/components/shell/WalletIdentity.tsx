"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Wallet, LogOut, UserCircle2 } from "lucide-react";
import { useIdentity } from "@/lib/client/identity";
import { CopyButton } from "./Breadcrumbs";
import { shortAddress, titleCase } from "@/lib/format";

/**
 * Connected participant identity. Real state: reflects whether a participant
 * is connected, who they are, and their exact address (with copy).
 */
export function WalletIdentity() {
  const { identities, connected, address, connect, disconnect, loading } =
    useIdentity();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (loading) {
    return (
      <span className="h-8 w-36 animate-pulse rounded-[3px] border border-line bg-surface" aria-hidden />
    );
  }

  if (!connected) {
    return (
      <div ref={ref} className="relative">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          className="btn-hard flex items-center gap-2 bg-ink px-3 py-1.5 text-[12.5px] font-medium text-white"
        >
          <Wallet className="h-3.5 w-3.5" strokeWidth={2} />
          Connect participant
          <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
        {open && (
          <div
            role="menu"
            aria-label="Connect as participant"
            className="absolute right-0 z-50 mt-2 w-80 border-2 border-line-strong bg-surface shadow-hard"
          >
            <div className="border-b border-line px-3.5 py-2.5">
              <p className="text-[12px] font-semibold text-ink">Act as participant</p>
              <p className="mt-0.5 text-[10.5px] leading-snug text-ink-secondary">
                Demo identities backed by server-held testnet keys (browser
                wallets cannot produce the required ML-DSA-87 signatures).
              </p>
            </div>
            {identities.length === 0 ? (
              <p className="px-3.5 py-3 text-[12px] text-danger">
                No demo identities available on the server.
              </p>
            ) : (
              <ul className="py-1">
                {identities.map((identity) => {
                  const pqcOk = identity.pqc?.registered && identity.pqc?.possessionProven;
                  return (
                    <li key={identity.address}>
                      <button
                        role="menuitem"
                        type="button"
                        onClick={() => {
                          connect(identity.address);
                          setOpen(false);
                        }}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas"
                      >
                        <UserCircle2 className="h-4.5 w-4.5 shrink-0 text-ink-secondary" strokeWidth={1.8} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="text-[12.5px] font-medium text-ink">
                              {identity.displayName ?? titleCase(identity.role)}
                            </span>
                            <span
                              className={[
                                "border px-1 py-px text-[9px] font-semibold uppercase tracking-wider",
                                pqcOk
                                  ? "border-accent-deep bg-accent/50 text-ink"
                                  : "border-warning/40 bg-warning-surface text-warning",
                              ].join(" ")}
                            >
                              {pqcOk ? "PQC ready" : "PQC check"}
                            </span>
                          </span>
                          <span className="block font-mono text-[11px] text-ink-secondary">
                            {shortAddress(identity.address)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2.5 rounded-[3px] border border-line bg-surface px-2.5 py-1.5 transition-colors hover:border-ink"
      >
        <span className="flex h-5 w-5 items-center justify-center bg-accent font-mono text-[10px] font-bold text-ink">
          {connected.role.charAt(0).toUpperCase()}
        </span>
        <span className="text-left leading-tight">
          <span className="block text-[11px] font-semibold text-ink">
            {titleCase(connected.role)}
          </span>
          <span className="font-mono text-[10.5px] text-ink-secondary">
            <span className="block max-w-[104px] truncate">{address ? shortAddress(address) : ""}</span>
          </span>
        </span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-secondary" strokeWidth={2} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Participant session"
          className="absolute right-0 z-50 mt-2 w-72 border-2 border-line-strong bg-surface shadow-hard"
        >
          <div className="border-b border-line px-3.5 py-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Connected as
            </p>
            <p className="mt-1 text-[13px] font-medium text-ink">
              {titleCase(connected.role)} participant
            </p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
                {address}
              </code>
              {address && <CopyButton value={address} label="Copy wallet address" />}
            </div>
            <p className="mt-2 text-[10.5px] leading-snug text-ink-faint">
              POC demo identity — signing keys are held by the coordination
              service for this testnet deployment.
            </p>
          </div>
          <div className="p-1">
            <button
              role="menuitem"
              type="button"
              onClick={() => {
                disconnect();
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-[12.5px] text-ink transition-colors hover:bg-danger-surface hover:text-danger"
            >
              <LogOut className="h-3.5 w-3.5" strokeWidth={2} />
              Disconnect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
