"use client";

import Link from "next/link";
import {
  Settings as SettingsIcon,
  SlidersHorizontal,
  Globe,
  ShieldCheck,
  Info,
  RotateCcw,
  KeyRound,
} from "lucide-react";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import { CheckPill } from "@/components/workspace/Security";
import { usePreferences, type WorkspacePreferences } from "@/lib/client/preferences";
import { useIdentity } from "@/lib/client/identity";
import { useNetwork } from "@/lib/client/use-network";
import { pqcState } from "@/lib/shared/security";
import { titleCase } from "@/lib/format";

export function SettingsScreen() {
  const { prefs, update, reset, ready } = usePreferences();
  const { connected, address, identities } = useIdentity();
  const { network } = useNetwork();

  const identity = connected
    ? identities.find((i) => i.address === connected.address) ?? null
    : null;
  const pqc = pqcState(identity?.pqc ?? null);

  return (
    <>
      <AppHeader crumbs={[{ label: "Settings" }]} />
      <PageHeader
        kicker="System"
        title="Settings"
        description="Presentation preferences for this browser, the network configuration this workspace reads from, and the security posture of your identity. Nothing here can change the deployed protocol."
      />

      <main className="px-5 py-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-3">
          <div className="space-y-8 xl:col-span-2">
            {/* A. Workspace preferences */}
            <Section
              title="Workspace preferences"
              label="This browser"
              aside={
                <button
                  type="button"
                  onClick={reset}
                  className="flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1.5 text-[11.5px] text-ink-secondary transition-colors hover:border-ink hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" strokeWidth={2} aria-hidden />
                  Reset to defaults
                </button>
              }
            >
              <div className="divide-y divide-line">
                <PreferenceRow
                  label="Workspace display name"
                  hint="Shown in the sidebar and overview header. Stored locally; never sent to the chain."
                >
                  <input
                    value={prefs.displayName}
                    onChange={(e) => update({ displayName: e.target.value })}
                    maxLength={40}
                    placeholder="e.g. Procurement desk"
                    disabled={!ready}
                    className="w-full border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none sm:w-64"
                  />
                </PreferenceRow>
                <PreferenceRow
                  label="Default landing page"
                  hint="Where the sidebar brand links to."
                >
                  <select
                    value={prefs.defaultLanding}
                    onChange={(e) => update({ defaultLanding: e.target.value as WorkspacePreferences["defaultLanding"] })}
                    disabled={!ready}
                    className="w-full border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none sm:w-64"
                  >
                    <option value="overview">Overview</option>
                    <option value="agreements">Agreements</option>
                    <option value="approvals">Approvals &amp; Inbox</option>
                  </select>
                </PreferenceRow>
                <PreferenceRow
                  label="Default agreement sorting"
                  hint="Initial sort of the agreements table."
                >
                  <select
                    value={prefs.defaultSort}
                    onChange={(e) => update({ defaultSort: e.target.value as WorkspacePreferences["defaultSort"] })}
                    disabled={!ready}
                    className="w-full border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none sm:w-64"
                  >
                    <option value="updated">Recently updated</option>
                    <option value="created">Recently created</option>
                    <option value="title">Title A–Z</option>
                    <option value="status">Status</option>
                  </select>
                </PreferenceRow>
                <PreferenceRow
                  label="Automatic refresh"
                  hint="Poll chain state periodically on list pages. When off, data updates only on manual refresh or after your own actions."
                >
                  <Toggle
                    checked={prefs.autoRefresh}
                    onChange={(v) => update({ autoRefresh: v })}
                    label={prefs.autoRefresh ? "On" : "Off"}
                  />
                </PreferenceRow>
                <PreferenceRow
                  label="Table density"
                  hint="Row spacing of the agreements table."
                >
                  <select
                    value={prefs.density}
                    onChange={(e) => update({ density: e.target.value as WorkspacePreferences["density"] })}
                    disabled={!ready}
                    className="w-full border border-line bg-canvas px-2.5 py-2 text-[12.5px] text-ink focus:border-ink focus:outline-none sm:w-64"
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </PreferenceRow>
              </div>
              <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-ink-faint">
                Preferences persist in this browser&apos;s local storage only. Clearing site
                data resets them; nothing is written to the chain or a server database.
              </p>
            </Section>

            {/* D. About */}
            <Section title="About" label="Application">
              <dl className="grid grid-cols-1 gap-x-8 gap-y-2 px-4 py-3.5 text-[12.5px] sm:grid-cols-2">
                <Row label="Application" value="QoreChain Coordination Workspace" />
                <Row label="Environment" value={network?.environment ?? "…"} mono />
                <Row label="Network" value={network ? `${network.chainName} · EVM ${network.chainId}` : "…"} mono />
                <Row label="Backend POC" value="Multi-party PQ coordination engine (Hardhat)" />
                <Row label="Signature scheme" value="ML-DSA-87 (FIPS 204) + secp256k1 hybrid" mono />
                <Row label="Commitments" value="SHAKE-256 over canonical terms" mono />
                <Row label="Frontend" value="Next.js App Router · Tailwind v4 · viem" />
                <Row label="Chain integration" value="CoordinationRegistry + PqcVerifier + PQC precompiles" />
              </dl>
            </Section>
          </div>

          {/* Right rail */}
          <div className="space-y-6">
            {/* C. Identity and security */}
            <Section
              title="Identity & security"
              label="Current session"
              aside={<CheckPill state={pqc.state} label={pqc.label} />}
            >
              <div className="px-4 py-3.5">
                {connected && address ? (
                  <dl className="space-y-1.5 text-[12.5px]">
                    <Row label="Participant" value={titleCase(connected.role)} />
                    <Row label="Wallet address" value={address} mono />
                    <Row
                      label="PQC registration"
                      value={identity?.pqc?.registered ? "Registered on-chain" : "Not registered"}
                    />
                    <Row
                      label="Proof of possession"
                      value={identity?.pqc?.possessionProven ? "Verified on-chain" : "Not proven"}
                    />
                    <Row
                      label="Signing key"
                      value={connected.canSign ? "Held server-side (demo)" : "Not held"}
                    />
                  </dl>
                ) : (
                  <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                    No participant connected.{" "}
                    <Link href="/participants" className="text-info underline-offset-2 hover:underline">
                      Open the participant directory
                    </Link>{" "}
                    to review identities and switch.
                  </p>
                )}
                <div className="mt-3 flex items-start gap-2 border border-line bg-canvas px-3 py-2.5">
                  <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-faint" strokeWidth={1.8} aria-hidden />
                  <p className="text-[11px] leading-relaxed text-ink-secondary">
                    Demo environment: identities are testnet accounts whose ML-DSA-87 keys
                    are held server-side by the coordination service. Private keys and
                    mnemonics are never exposed through this interface, and there is no
                    seed-phrase export or recovery flow.
                  </p>
                </div>
                <Link
                  href="/participants"
                  className="btn-hard mt-3 inline-flex w-full items-center justify-center gap-2 bg-ink px-4 py-2 text-[13px] font-medium text-white"
                >
                  <ShieldCheck className="h-4 w-4" strokeWidth={2} />
                  Manage identities
                </Link>
              </div>
            </Section>

            {/* B. Network configuration (read-only) */}
            <Section
              title="Network configuration"
              label="Read-only"
              aside={
                <span className="border border-line bg-canvas px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-ink-faint">
                  Fixed by deployment
                </span>
              }
            >
              <dl className="space-y-1.5 px-4 py-3.5 text-[12.5px]">
                <Row label="Network" value={network?.chainName ?? "…"} mono />
                <Row label="Native chain ID" value={network?.nativeChainId ?? "…"} mono />
                <Row label="EVM chain ID" value={network ? String(network.chainId) : "…"} mono />
                <Row label="EVM RPC" value={network?.endpoints?.evmRpc ?? "…"} mono />
                <Row label="Consensus RPC" value={network?.endpoints?.rpc ?? "…"} mono />
                <Row label="REST (LCD)" value={network?.endpoints?.rest ?? "…"} mono />
                <Row label="CoordinationRegistry" value={network?.registryAddress ?? "…"} mono />
                <Row label="PqcVerifier" value={network?.verifierAddress ?? "…"} mono />
              </dl>
              <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-ink-faint">
                The network is fixed by the deployment configuration — there is no network
                switching in this workspace, and none is simulated here. Server-side
                configuration values (endpoints, contract addresses) are overridable by
                environment variables at deployment time; no secrets are exposed.
              </p>
            </Section>
          </div>
        </div>
      </main>
    </>
  );
}

function Section({
  title,
  label,
  aside,
  children,
}: {
  title: string;
  label: string;
  aside?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="border border-line bg-surface" aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{label}</p>
          <h2 className="mt-0.5 text-[15px] font-semibold tracking-tight text-ink">{title}</h2>
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function PreferenceRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0 max-w-md">
        <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
          <SlidersHorizontal className="h-3.5 w-3.5 text-ink-faint" strokeWidth={1.8} aria-hidden />
          {label}
        </p>
        <p className="mt-0.5 text-[11.5px] leading-snug text-ink-secondary">{hint}</p>
      </div>
      {children}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2"
    >
      <span
        className={[
          "relative h-5 w-9 border transition-colors",
          checked ? "border-line-strong bg-accent" : "border-line bg-canvas",
        ].join(" ")}
        aria-hidden
      >
        <span
          className={[
            "absolute top-0.5 h-3.5 w-3.5 border border-line-strong transition-all",
            checked ? "left-[18px] bg-ink" : "left-0.5 bg-surface",
          ].join(" ")}
        />
      </span>
      <span className="text-[12px] text-ink">{label}</span>
    </button>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-ink-secondary">{label}</dt>
      <dd className={["min-w-0 break-all text-right text-ink", mono ? "font-mono text-[11.5px]" : "font-medium"].join(" ")}>
        {value}
      </dd>
    </div>
  );
}
