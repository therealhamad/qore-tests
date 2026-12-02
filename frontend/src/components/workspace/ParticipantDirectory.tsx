"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  KeyRound,
  ShieldCheck,
  CircleCheck,
  CircleDashed,
  Fingerprint,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { shortAddress, titleCase } from "@/lib/format";
import type { ParticipantDirectoryEntry } from "@/lib/types";

/**
 * Directory card for one configured participant. Expands to the cryptographic
 * identity details and their per-agreement involvement.
 */
export function ParticipantDirectoryCard({
  participant,
  isConnected,
}: {
  participant: ParticipantDirectoryEntry;
  isConnected: boolean;
}) {
  const [open, setOpen] = useState(false);
  const pqcOk = participant.pqc?.registered && participant.pqc.possessionProven;

  return (
    <article
      className={[
        "border bg-surface",
        isConnected ? "border-line-strong shadow-hard-sm" : "border-line",
      ].join(" ")}
      aria-label={`Participant ${participant.keystoreRole}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3.5">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-canvas font-mono text-[14px] font-bold text-ink">
            {participant.keystoreRole.charAt(0).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold tracking-tight text-ink">
              {titleCase(participant.keystoreRole)}
            </p>
            <div className="mt-0.5 flex items-center gap-1.5">
              <code className="font-mono text-[11.5px] text-ink-secondary">
                {shortAddress(participant.address)}
              </code>
              <CopyButton value={participant.address} label="Copy wallet address" className="h-5 w-5" />
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isConnected && (
            <span className="border border-line-strong bg-accent px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-ink">
              Connected
            </span>
          )}
          <span
            className={[
              "flex items-center gap-1 border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider",
              pqcOk
                ? "border-accent-deep bg-accent/50 text-ink"
                : participant.pqc?.registered
                  ? "border-warning/40 bg-warning-surface text-warning"
                  : "border-line bg-canvas text-ink-faint",
            ].join(" ")}
          >
            <KeyRound className="h-3 w-3" strokeWidth={2} aria-hidden />
            {pqcOk ? "PQC ready" : participant.pqc?.registered ? "Possession unproven" : "Not registered"}
          </span>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 px-4 py-3 text-[12px] sm:grid-cols-3">
        <div>
          <dt className="text-ink-faint">Agreements</dt>
          <dd className="font-mono font-medium text-ink">{participant.agreementCount}</dd>
        </div>
        <div>
          <dt className="text-ink-faint">ML-DSA algorithm</dt>
          <dd className="font-mono text-ink">
            {participant.pqc?.algorithm != null ? `id ${participant.pqc.algorithm}` : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-ink-faint">Signing key</dt>
          <dd className={participant.canSign ? "text-ink" : "text-ink-faint"}>
            {participant.canSign ? "Available (server-held)" : "Not held"}
          </dd>
        </div>
      </dl>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] font-medium text-ink-secondary transition-colors hover:text-ink"
      >
        {open ? "Hide details" : "Identity & agreement details"}
        <ChevronDown
          className={["h-4 w-4 transition-transform", open ? "rotate-180" : ""].join(" ")}
          strokeWidth={2}
          aria-hidden
        />
      </button>

      {open && (
        <div className="space-y-4 border-t border-line bg-canvas px-4 py-3.5">
          {/* Cryptographic identity */}
          <section>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Cryptographic identity (live verifier read)
            </p>
            <dl className="mt-1.5 space-y-1.5 text-[12px]">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-secondary">Wallet address</dt>
                <dd className="min-w-0">
                  <code className="block truncate font-mono text-[11px] text-ink">
                    {participant.address}
                  </code>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-secondary">
                  <Fingerprint className="h-3.5 w-3.5 text-ink-faint" strokeWidth={1.8} aria-hidden />
                  ML-DSA public key fingerprint
                </dt>
                <dd className="flex shrink-0 items-center gap-1.5">
                  <code className="whitespace-nowrap font-mono text-[11px] text-ink">
                    {participant.pqcKeyFingerprint
                      ? `sha256:${participant.pqcKeyFingerprint}`
                      : "—"}
                  </code>
                  {participant.pqcKeyFingerprint && (
                    <CopyButton
                      value={`sha256:${participant.pqcKeyFingerprint}`}
                      label="Copy public key fingerprint"
                      className="h-5 w-5"
                    />
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-ink-secondary">Key registration</dt>
                <dd className="flex items-center gap-1 font-medium">
                  {participant.pqc?.registered ? (
                    <>
                      <CircleCheck className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2.4} aria-hidden />
                      <span className="text-ink">Registered</span>
                    </>
                  ) : (
                    <>
                      <CircleDashed className="h-3.5 w-3.5 text-ink-faint" strokeWidth={2} aria-hidden />
                      <span className="text-ink-faint">Not registered</span>
                    </>
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-ink-secondary">
                  <ShieldCheck className="h-3.5 w-3.5 text-ink-faint" strokeWidth={1.8} aria-hidden />
                  Proof of possession
                </dt>
                <dd className="flex items-center gap-1 font-medium">
                  {participant.pqc?.possessionProven ? (
                    <>
                      <CircleCheck className="h-3.5 w-3.5 text-accent-deep" strokeWidth={2.4} aria-hidden />
                      <span className="text-ink">Proven on-chain</span>
                    </>
                  ) : (
                    <>
                      <CircleDashed className="h-3.5 w-3.5 text-ink-faint" strokeWidth={2} aria-hidden />
                      <span className="text-ink-faint">Not proven</span>
                    </>
                  )}
                </dd>
              </div>
            </dl>
          </section>

          {/* Agreement involvement */}
          <section>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Agreement involvement · role is per agreement
            </p>
            {participant.agreements.length === 0 ? (
              <p className="mt-1.5 text-[12px] text-ink-secondary">
                Not a party to any agreement yet.
              </p>
            ) : (
              <ul className="mt-1.5 divide-y divide-line border border-line bg-surface">
                {participant.agreements.map((a) => (
                  <li key={a.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <Link
                      href={`/agreements/${a.key}`}
                      className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-ink hover:underline"
                    >
                      {a.title} <span className="font-mono text-[11px] text-ink-secondary">{a.reference}</span>
                    </Link>
                    <span className="text-[11.5px] text-ink-secondary">{a.role}</span>
                    <StatusBadge state={a.state} size="sm" />
                    <span className="flex items-center gap-2 text-[11px]">
                      <span className={a.approved ? "text-ink" : "text-ink-faint"}>
                        {a.approved ? "✓ approved" : "pending approval"}
                      </span>
                      <span className={a.confirmed ? "text-ink" : "text-ink-faint"}>
                        {a.confirmed ? "✓ confirmed" : "not confirmed"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="text-[10.5px] leading-relaxed text-ink-faint">
            Demo environment — signing keys for these testnet identities are held
            server-side by the coordination service. Private keys and mnemonics
            are never exposed through this interface.
          </p>
        </div>
      )}
    </article>
  );
}
