"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Wallet, LogOut, UserCircle2, ShieldCheck, ShieldAlert, ExternalLink } from "lucide-react";
import { useIdentity } from "@/lib/client/identity";
import { useWallet, walletCanAuthorize } from "@/lib/client/wallet";
import { CopyButton } from "./Breadcrumbs";
import { shortAddress, titleCase } from "@/lib/format";

/**
 * Header identity control. Two separate concepts, shown separately:
 *
 *  - QoreX wallet connection: the user's actual wallet account, matched
 *    against the participant directory and its on-chain key status. A
 *    connected address authorizes actions only when it matches a configured
 *    participant with a verified registered key.
 *  - Demo identity: the server-held testnet keys used by this deployment's
 *    demo mode. Always labeled as demo; never presented as wallet auth.
 */
export function WalletIdentity() {
  const { identities, connected, address, connect, disconnect, loading } =
    useIdentity();
  const wallet = useWallet();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (loading || wallet.status === "detecting") {
    return (
      <span className="h-8 w-36 animate-pulse rounded-[3px] border border-line bg-surface" aria-hidden />
    );
  }

  // ---- wallet connected: the wallet identity leads -------------------------
  if (wallet.status === "connected") {
    const authorized = walletCanAuthorize(wallet);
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
            {(wallet.match?.role ?? "Q").charAt(0).toUpperCase()}
          </span>
          <span className="text-left leading-tight">
            <span className="block text-[11px] font-semibold text-ink">
              {wallet.match?.role ? titleCase(wallet.match.role) : "Wallet connected"}
            </span>
            <span className="font-mono text-[10.5px] text-ink-secondary">
              <span className="block max-w-[104px] truncate">
                {shortAddress(wallet.evmAddress ?? "")}
              </span>
            </span>
          </span>
          <span
            className={[
              "border px-1 py-px text-[8.5px] font-semibold uppercase tracking-wider",
              authorized
                ? "border-accent-deep bg-accent/50 text-ink"
                : "border-warning/40 bg-warning-surface text-warning",
            ].join(" ")}
          >
            {authorized ? "QoreX" : "Unverified"}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-secondary" strokeWidth={2} />
        </button>
        {open && (
          <div
            role="menu"
            aria-label="Wallet session"
            className="absolute right-0 z-50 mt-2 w-80 border-2 border-line-strong bg-surface shadow-hard"
          >
            <div className="border-b border-line px-3.5 py-3">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                QoreX wallet
              </p>
              <p className="mt-1 text-[13px] font-medium text-ink">
                {wallet.match?.role
                  ? `${titleCase(wallet.match.role)} participant`
                  : "Connected account"}
              </p>
              <div className="mt-1.5 flex items-center gap-1.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary">
                  {wallet.evmAddress}
                </code>
                {wallet.evmAddress && (
                  <CopyButton value={wallet.evmAddress} label="Copy wallet address" />
                )}
              </div>
              {wallet.qorAddress && (
                <p className="mt-1 truncate font-mono text-[10.5px] text-ink-faint">
                  native {shortAddress(wallet.qorAddress, 8)}
                </p>
              )}
              <div className="mt-2.5">
                {authorized ? (
                  <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-ink-secondary">
                    <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-accent-deep" strokeWidth={2} aria-hidden />
                    Matched to a workspace participant with a verified on-chain
                    ML-DSA-87 key. Agreement signatures are requested from your
                    wallet.
                  </p>
                ) : (
                  <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-warning">
                    <ShieldAlert className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                    {wallet.match?.role == null
                      ? "This account is not a configured participant of this workspace, so it cannot authorize agreement actions."
                      : "The participant's ML-DSA-87 key is not fully verified on-chain, so agreement actions are unavailable."}
                  </p>
                )}
                {!wallet.canSignArbitrary && (
                  <p className="mt-1.5 text-[10.5px] leading-snug text-ink-secondary">
                    This QoreX build does not expose message signing yet —
                    wallet-signed approvals need a build with the
                    <span className="font-mono"> signArbitrary </span>
                    capability.
                  </p>
                )}
              </div>
            </div>
            <div className="p-1">
              <button
                role="menuitem"
                type="button"
                onClick={() => {
                  wallet.disconnect();
                  setOpen(false);
                }}
                className="flex w-full items-center gap-2.5 rounded-sm px-2.5 py-2 text-[12.5px] text-ink transition-colors hover:bg-danger-surface hover:text-danger"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={2} />
                Disconnect wallet
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- demo identity active, no wallet: show the demo chip -----------------
  if (connected) {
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
            <span className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-ink">{titleCase(connected.role)}</span>
              <span className="border border-line bg-canvas px-1 py-px text-[8.5px] font-semibold uppercase tracking-wider text-ink-secondary">
                Demo
              </span>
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
            aria-label="Demo participant session"
            className="absolute right-0 z-50 mt-2 w-80 border-2 border-line-strong bg-surface shadow-hard"
          >
            <div className="border-b border-line px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                Demo identity
                <span className="border border-line bg-canvas px-1 py-px text-[8.5px] tracking-wider text-ink-secondary">
                  server-held keys
                </span>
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
              <p className="mt-2 text-[10.5px] leading-snug text-ink-secondary">
                Actions in this session are signed by the coordination
                service&apos;s testnet keys — not by your own wallet. Connect
                QoreX to sign with your own registered key.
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
                Leave demo identity
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ---- nothing connected: offer QoreX first, demo second -------------------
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
        Connect QoreX
        <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Connect"
          className="absolute right-0 z-50 mt-2 w-80 border-2 border-line-strong bg-surface shadow-hard"
        >
          <div className="border-b border-line px-3.5 py-3">
            <p className="text-[12px] font-semibold text-ink">Connect QoreX</p>
            {wallet.status === "not-installed" ? (
              <p className="mt-1 text-[11px] leading-snug text-ink-secondary">
                The QoreX wallet extension was not detected in this browser.
                Install it from{" "}
                <a
                  href="https://docs.qorechain.io/qorex/browser-extension/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-0.5 text-info underline-offset-2 hover:underline"
                >
                  qorechain.io <ExternalLink className="h-2.5 w-2.5" aria-hidden />
                </a>
                , then reload this page.
              </p>
            ) : wallet.error ? (
              <p className="mt-1 text-[11px] leading-snug text-danger">{wallet.error}</p>
            ) : (
              <p className="mt-1 text-[11px] leading-snug text-ink-secondary">
                Connect your wallet to act as a participant. Agreement
                signatures are then requested from your own wallet — the server
                never signs for you.
              </p>
            )}
            <button
              type="button"
              disabled={wallet.status === "connecting" || wallet.status === "not-installed"}
              onClick={() => void wallet.connect()}
              className="btn-hard mt-2.5 flex w-full items-center justify-center gap-2 bg-ink px-3 py-2 text-[12px] font-medium text-white"
            >
              <Wallet className="h-3.5 w-3.5" strokeWidth={2} />
              {wallet.status === "connecting" ? "Connecting…" : "Connect QoreX wallet"}
            </button>
          </div>
          <div className="px-3.5 py-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Demo mode
            </p>
            <p className="mt-0.5 text-[10.5px] leading-snug text-ink-secondary">
              Act as a demo participant with server-held testnet keys. Every
              action is labeled as demo-signed.
            </p>
            {identities.length === 0 ? (
              <p className="mt-1.5 text-[11px] text-danger">
                No demo identities available on the server.
              </p>
            ) : (
              <ul className="mt-1.5 space-y-1">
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
                        className="flex w-full items-center gap-3 rounded-sm border border-line px-2.5 py-2 text-left transition-colors hover:bg-canvas"
                      >
                        <UserCircle2 className="h-4 w-4 shrink-0 text-ink-secondary" strokeWidth={1.8} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="text-[12px] font-medium text-ink">
                              {identity.displayName ?? titleCase(identity.role)}
                            </span>
                            <span className="border border-line bg-canvas px-1 py-px text-[8.5px] font-semibold uppercase tracking-wider text-ink-secondary">
                              Demo
                            </span>
                            <span
                              className={[
                                "border px-1 py-px text-[8.5px] font-semibold uppercase tracking-wider",
                                pqcOk
                                  ? "border-accent-deep bg-accent/50 text-ink"
                                  : "border-warning/40 bg-warning-surface text-warning",
                              ].join(" ")}
                            >
                              {pqcOk ? "PQC ready" : "PQC check"}
                            </span>
                          </span>
                          <span className="block font-mono text-[10.5px] text-ink-secondary">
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
        </div>
      )}
    </div>
  );
}
