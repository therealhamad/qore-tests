"use client";

import { useEffect, useState } from "react";
import {
  RefreshCw,
  ShieldCheck,
  KeyRound,
  FileLock2,
  Lock,
  Copy,
  Check,
  Globe,
  Layers,
} from "lucide-react";
import Link from "next/link";
import { AppHeader } from "@/components/shell/AppHeader";
import { PageHeader } from "@/components/workspace/PageHeader";
import { SecurityCheckRow, CheckPill, InfoDisclosure, stateLabel } from "@/components/workspace/Security";
import { CopyButton } from "@/components/shell/Breadcrumbs";
import { useNetwork } from "@/lib/client/use-network";
import { useIdentity } from "@/lib/client/identity";
import { useWindow } from "@/lib/client/use-window";
import { useAgreements } from "@/lib/client/use-agreements";
import {
  fetchParticipantsDirectory,
  fetchAgreement,
  openWindow,
  type NetworkState,
} from "@/lib/client/api";
import { securityChecks, classifyNetwork, pqcState, windowState } from "@/lib/shared/security";
import { formatMicros, shortAddress, titleCase } from "@/lib/format";
import type { ParticipantDirectoryEntry } from "@/lib/types";

export function NetworkSecurityScreen() {
  const { network, error, } = useNetwork(15000);
  const { connected, address } = useIdentity();
  const windowState_ = useWindow(address);
  const [participants, setParticipants] = useState<ParticipantDirectoryEntry[] | null>(null);
  const [participantsError, setParticipantsError] = useState<string | null>(null);
  const { agreements } = useAgreements(null);
  const [commitmentExample, setCommitmentExample] = useState<{
    reference: string;
    version: number;
    commitment: string;
  } | null>(null);

  // Fetch one full agreement view to show a real verified commitment example.
  useEffect(() => {
    const first = agreements[0];
    if (!first || commitmentExample) return;
    void (async () => {
      try {
        const view = await fetchAgreement(first.key, null);
        const v = view.versions.find((x) => x.termsProvenance === "verified-off-chain" && x.isCurrent);
        if (v) {
          setCommitmentExample({
            reference: view.reference ?? view.agreementId,
            version: v.version,
            commitment: v.commitment,
          });
        }
      } catch {
        // example stays unavailable — the page says so honestly
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agreements]);

  const loadParticipants = async () => {
    try {
      setParticipants(await fetchParticipantsDirectory());
      setParticipantsError(null);
    } catch (err) {
      setParticipantsError(err instanceof Error ? err.message : "Directory unavailable");
    }
  };

  useEffect(() => {
    void loadParticipants();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const net = classifyNetwork(network);
  const checks = securityChecks({
    network: network
      ? {
          reachable: network.reachable,
          registryDeployed: network.registryDeployed ?? null,
          verifierDeployed: network.verifierDeployed ?? null,
        }
      : null,
    precompiles: network?.precompiles ?? null,
    participants,
    window: windowState_.status,
    checkedParticipant: Boolean(address),
  });

  const verifiedExample = commitmentExample;

  return (
    <>
      <AppHeader crumbs={[{ label: "Network & Security" }]} />
      <PageHeader
        kicker="System"
        title="Network & Security"
        description="The QoreChain Diana infrastructure this workspace runs on: live network state, the deployed contracts, the post-quantum signature stack, and the authorization windows that bound every write."
        aside={
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-[12px] text-ink-secondary transition-colors hover:border-ink hover:text-ink"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
            Re-run checks
          </button>
        }
     />

      <main className="px-5 py-6 lg:px-8">
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-3">
          <div className="space-y-8 xl:col-span-2">
            {/* A. Network overview */}
            <Section
              title="Network"
              label="Live state"
              aside={<CheckPill state={net.state} label={net.label} />}
            >
              <dl className="grid grid-cols-1 gap-x-8 gap-y-2 px-4 py-3.5 text-[12.5px] sm:grid-cols-2">
                <Row label="Network" value={network?.chainName ?? "…"} mono />
                <Row label="EVM chain ID" value={network ? String(network.chainId) : "…"} mono />
                <Row label="Native chain ID" value={network?.nativeChainId ?? "…"} mono />
                <Row
                  label="Latest observed block"
                  value={network?.latestBlock ? Number(network.latestBlock).toLocaleString("en-US") : "—"}
                  mono
               />
                <Row label="EVM RPC endpoint" value={network?.endpoints?.evmRpc ?? "—"} mono />
                <Row label="Consensus RPC endpoint" value={network?.endpoints?.rpc ?? "—"} mono />
                <Row label="REST (LCD) endpoint" value={network?.endpoints?.rest ?? "—"} mono />
                <Row
                  label="Last successful check"
                  value={network?.checkedAt ? new Date(network.checkedAt).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }) : "—"}
                  mono
               />
              </dl>
              {error && (
                <p className="border-t border-danger/40 bg-danger-surface px-4 py-2.5 text-[12px] text-danger">
                  {error}
                </p>
              )}
              <div className="border-t border-line">
                <InfoDisclosure question="Why does this workspace run on QoreChain Diana?" defaultOpen>
                  <p>
                    Every approval, dispute resolution and completion confirmation in this
                    workspace is an ML-DSA-87 (post-quantum) signature that the chain itself
                    verifies through native precompiles before the transaction is admitted.
                    Diana is QoreChain&apos;s public testnet (EVM chain ID 9800) with those
                    precompiles active — a conventional EVM chain could not verify these
                    signatures on-chain.
                  </p>
                </InfoDisclosure>
              </div>
            </Section>

            {/* B. Deployed contracts */}
            <Section title="Deployed contracts" label="Integration">
              <div className="divide-y divide-line">
                <ContractRow
                  name="CoordinationRegistry"
                  address={network?.registryAddress ?? "—"}
                  deployed={network?.registryDeployed ?? null}
                  role="Holds agreements, versions and commitments; verifies every participant signature on-chain."
                  functions={["createAgreement", "approve", "openDispute", "resolveDispute", "amendAgreement", "confirmCompletion"]}
                  explorer={network?.explorerUrl ?? null}
               />
                <ContractRow
                  name="PqcVerifier"
                  address={network?.verifierAddress ?? "—"}
                  deployed={network?.verifierDeployed ?? null}
                  role="Bridges the registry to the chain's PQC precompiles; enforces registered, possession-proven keys."
                  functions={["verifyFor", "verifyWithKey", "keyStatus"]}
                  explorer={network?.explorerUrl ?? null}
               />
              </div>
              <div className="border-t border-line px-4 py-2.5 text-[11.5px] leading-relaxed text-ink-faint">
                The POC deployment also includes a WindowTarget test contract; it is not part
                of this application&apos;s integration and is not listed here.
                {network?.registryCodeHash && (
                  <>
                    {" "}
                    Registry code fingerprint:{" "}
                    <span className="font-mono">{network.registryCodeHash}</span>.
                  </>
                )}
              </div>
            </Section>

            {/* C. Post-quantum cryptography */}
            <Section
              title="Post-quantum cryptography"
              label="Live verifier reads"
              aside={
                <CheckPill
                  state={
                    participants?.length &&
                    participants.every((p) => p.pqc?.registered && p.pqc.possessionProven)
                      ? "pass"
                      : participants?.length
                        ? "warn"
                        : "unknown"
                  }
                  label={
                    participants?.length && participants.every((p) => p.pqc?.registered && p.pqc.possessionProven)
                      ? "All keys proven"
                      : participants?.length
                        ? "Check breakdown"
                        : "Not checked"
                  }
               />
              }
            >
              <div className="space-y-3 px-4 py-3.5">
                <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                  This workspace uses QoreChain&apos;s <strong className="text-ink">hybrid signing</strong> model:
                  every account has a conventional secp256k1 key (its EVM identity and the
                  signer of ordinary transactions) <em>and</em> an ML-DSA-87 post-quantum key
                  registered on-chain with proof of possession. Agreement approvals are not
                  ordinary wallet signatures — they are individual ML-DSA-87 signatures over
                  version-bound messages, verified by the chain through the{" "}
                  <code className="font-mono text-[11.5px]">pqcVerify</code> precompile (0x0A01)
                  against the key registered for the signer.
                </p>

                {/* Precompile status */}
                <div className="border border-line bg-canvas px-3.5 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                    Verification precompiles
                  </p>
                  <div className="mt-2 space-y-1.5 text-[12px]">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-ink">pqcVerify · 0x0A01</span>
                      <CheckPill
                        state={
                          network?.precompiles == null
                            ? "unknown"
                            : network.precompiles.pqcVerify.referencedByVerifierCode
                              ? "pass"
                              : "fail"
                        }
                        label={
                          network?.precompiles == null
                            ? "Not checked"
                            : network.precompiles.pqcVerify.referencedByVerifierCode
                              ? "Referenced by verifier"
                              : "Not referenced"
                        }
                     />
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-ink">pqcKeyStatus · 0x0A02</span>
                      <CheckPill
                        state={
                          network?.precompiles == null
                            ? "unknown"
                            : network.precompiles.pqcKeyStatus.referencedByVerifierCode
                              ? "pass"
                              : "fail"
                        }
                        label={
                          network?.precompiles == null
                            ? "Not checked"
                            : network.precompiles.pqcKeyStatus.referencedByVerifierCode
                              ? "Referenced by verifier"
                              : "Not referenced"
                        }
                     />
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-ink-faint">
                    Check method: the deployed PqcVerifier bytecode is searched for the
                    precompile address constants — a real observation about this deployment,
                    not a configured flag.
                  </p>
                </div>

                {/* Participant breakdown — horizontally scrollable on narrow
                    screens so the technical table never overflows the page. */}
                <div className="overflow-x-auto border border-line">
                  <table className="w-full min-w-[560px] text-[12px]">
                    <thead>
                      <tr className="border-b border-line bg-canvas text-left">
                        <th className="whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Participant</th>
                        <th className="whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Registered</th>
                        <th className="whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Algorithm</th>
                        <th className="whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Possession</th>
                        <th className="whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">Key match</th>
                      </tr>
                    </thead>
                    <tbody>
                      {participantsError ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-3 text-[12px] text-danger">
                            {participantsError}
                          </td>
                        </tr>
                      ) : !participants ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-3 text-[12px] text-ink-faint">
                            Reading verifier status…
                          </td>
                        </tr>
                      ) : (
                        participants.map((p) => {
                          const reg = pqcState(p.pqc);
                          const match =
                            p.keyMatch == null
                              ? { state: "unknown" as const, label: "Not checked" }
                              : p.keyMatch
                                ? { state: "pass" as const, label: "Match" }
                                : { state: "fail" as const, label: "Mismatch" };
                          return (
                            <tr key={p.address} className="border-b border-line last:border-b-0">
                              <td className="px-3 py-2">
                                <p className="font-medium text-ink">{titleCase(p.keystoreRole)}</p>
                                <p className="font-mono text-[10.5px] text-ink-secondary">{shortAddress(p.address)}</p>
                              </td>
                              <td className="px-3 py-2">
                                <CheckPill state={reg.state} label={reg.label} />
                              </td>
                              <td className="px-3 py-2 font-mono text-ink">
                                {p.pqc?.algorithm != null ? `id ${p.pqc.algorithm} (ML-DSA-87)` : "—"}
                              </td>
                              <td className="px-3 py-2">
                                {p.pqc?.possessionProven ? (
                                  <span className="text-ink">Proven</span>
                                ) : (
                                  <span className="text-ink-faint">Not proven</span>
                                )}
                              </td>
                              <td className="px-3 py-2">
                                <CheckPill state={match.state} label={match.label} />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="text-[11px] leading-relaxed text-ink-faint">
                  &ldquo;Key match&rdquo; compares the fingerprint of the key registered on-chain
                  against the keystore&apos;s ML-DSA public key — confirming the chain verifies
                  exactly the keys this workspace holds. No private key material is exposed.
                </p>

                <div className="space-y-2">
                  <InfoDisclosure question="Why ML-DSA-87, and why does it matter?">
                    <p>
                      ML-DSA-87 (FIPS 204, formerly Dilithium) is a NIST-standardised
                      post-quantum signature scheme. Signatures made with it are believed
                      resistant to attacks by large quantum computers, which threaten the
                      elliptic-curve signatures conventional wallets use. This workspace
                      requires every agreement decision to carry an ML-DSA-87 signature
                      verified on-chain — the strongest widely-available guarantee available
                      on this chain today. No system can be declared unconditionally
                      &ldquo;quantum-proof&rdquo;; this is the deployed mitigation, verified end-to-end
                      on this testnet.
                    </p>
                  </InfoDisclosure>
                  <InfoDisclosure question="Why are signatures version-bound?">
                    <p>
                      Each approval signature binds the agreement key, the version number and
                      that version&apos;s commitment. When an agreement is amended, a new version
                      with a new commitment is created — old approvals are bound to old
                      versions and can never be replayed for the new terms. Completion
                      confirmations are counted per version for the same reason.
                    </p>
                  </InfoDisclosure>
                </div>

                <p className="mt-3 text-[12px]">
                  <Link
                    href="/app/participants"
                    className="text-info underline-offset-2 hover:underline"
                  >
                    Full participant directory — per-agreement roles, approval and
                    completion status →
                  </Link>
                </p>
              </div>
            </Section>

            {/* SHAKE-256 commitments */}
            <Section title="Commitments" label="SHAKE-256">
              <div className="px-4 py-3.5">
                <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                  The registry never stores commercial terms. Instead, the application
                  canonicalizes the terms (fixed field order, fixed encoding) and hashes them
                  with <strong className="text-ink">SHAKE-256</strong> (FIPS 202) into a 32-byte
                  commitment. Every approval signature binds to that commitment, and any terms
                  record this application holds can be re-verified against the on-chain value —
                  without the terms themselves being public on-chain. Note: a commitment proves
                  integrity, not confidentiality — the terms exist off-chain in full.
                </p>
                {verifiedExample ? (
                  <div className="mt-3 border border-line bg-canvas px-3.5 py-3">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
                      Verified example · {verifiedExample.reference} · version {verifiedExample.version}
                    </p>
                    <div className="mt-1.5 flex items-start gap-2">
                      <code className="min-w-0 flex-1 break-all font-mono text-[10.5px] leading-relaxed text-ink">
                        {verifiedExample.commitment}
                      </code>
                      <CopyButton value={verifiedExample.commitment} label="Copy commitment" />
                    </div>
                    <p className="mt-1.5 flex items-center gap-1.5 text-[11px] text-ink-secondary">
                      <Check className="h-3 w-3 text-accent-deep" strokeWidth={3} aria-hidden />
                      Application terms record verified against this on-chain commitment
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 border border-dashed border-line px-3 py-2.5 text-[12px] text-ink-secondary">
                    No commitment-verified terms record is currently available to show as an example.
                  </p>
                )}
                <div className="mt-3">
                  <InfoDisclosure question="Why commitments instead of storing terms on-chain?">
                    <p>
                      Terms can contain commercially sensitive detail. Storing only the hash
                      keeps the chain minimal while making the terms tamper-evident: once
                      participants sign a commitment, the terms cannot be changed without
                      producing a different hash — which would require a new version and fresh
                      approvals from everyone.
                    </p>
                  </InfoDisclosure>
                </div>
              </div>
            </Section>

            {/* QoreSeal */}
            <Section title="QoreSeal" label="Infrastructure · not yet integrated">
              <div className="px-4 py-3.5">
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border border-warning/40 bg-warning-surface">
                    <Lock className="h-3.5 w-3.5 text-warning" strokeWidth={2} aria-hidden />
                  </span>
                  <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                    <strong className="text-ink">Status: available infrastructure, not integrated into this application.</strong>{" "}
                    The backend POC validated QoreSeal on Diana — ML-KEM-1024 + X25519
                    key registration on-chain, sealing a confidential delivery note to two
                    recipients, opening it, and negative controls (wrong key, wrong associated
                    data) — but this workspace does not yet use it for agreement evidence.
                    Dispute evidence notes in this application are application-side text and
                    are <em>not</em> encrypted by QoreSeal.
                  </p>
                </div>
                <div className="mt-3">
                  <InfoDisclosure question="What would QoreSeal add to the agreement workflow?">
                    <p>
                      QoreSeal seals a document to the ML-KEM keys of chosen recipients, with
                      associated data binding it to the agreement. The ciphertext could be
                      stored or referenced off-chain while only the participants holding the
                      right keys can open it — supporting confidential delivery notes or
                      evidence attachments without putting their contents on-chain. The
                      commitment model above covers terms integrity; QoreSeal would cover
                      confidential document exchange.
                    </p>
                  </InfoDisclosure>
                </div>
              </div>
            </Section>
          </div>

          {/* Right rail: summary + windows */}
          <div className="space-y-6">
            <Section title="Security status" label="Live checks">
              <div>
                {checks.map((c) => (
                  <SecurityCheckRow key={c.key} check={c} />
                ))}
              </div>
              <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-ink-faint">
                Every status above comes from a real check performed while this page
                loaded. Unchecked items read &ldquo;Not checked&rdquo; — never green. This summary
                describes deployed infrastructure, not a general security score.
              </p>
            </Section>

            {/* Authorization windows */}
            <Section
              title="Authorization window"
              label={connected ? titleCase(connected.role) : "Connect a participant"}
              aside={<CheckPill {...windowState(windowState_.status)} />}
            >
              <div className="px-4 py-3.5">
                {!connected || !address ? (
                  <p className="text-[12.5px] leading-relaxed text-ink-secondary">
                    Connect a participant to see their live EVM authorization window.
                  </p>
                ) : windowState_.status ? (
                  <dl className="space-y-1.5 text-[12px]">
                    <Row label="Status" value={windowState(windowState_.status).label} />
                    <Row label="Transactions used" value={`${windowState_.status.usedTxs ?? "—"} of ${windowState_.status.maxTxs}`} mono />
                    <Row
                      label="Spend budget"
                      value={
                        windowState_.status.remainingValueUqor != null
                          ? `${Number(windowState_.status.remainingValueUqor).toLocaleString("en-US")} of ${Number(windowState_.status.maxValueUqor).toLocaleString("en-US")} uqor remaining`
                          : `${Number(windowState_.status.maxValueUqor).toLocaleString("en-US")} uqor cap`
                      }
                      mono
                   />
                    <Row label="Remaining blocks" value={windowState_.status.remainingBlocks ?? "—"} mono />
                    <Row label="Expires at block" value={windowState_.status.expiryHeight} mono />
                    <Row
                      label="Allowed targets"
                      value={
                        windowState_.status.allowedTargets.length
                          ? windowState_.status.allowedTargets.map((t) => shortAddress(t)).join(", ")
                          : "unrestricted"
                      }
                      mono
                   />
                  </dl>
                ) : (
                  <p className="text-[12.5px] text-ink-secondary">Reading window status…</p>
                )}

                {connected && address && windowState_.status && !windowState_.status.live && (
                  <div className="mt-3 border border-warning/40 bg-warning-surface px-3 py-2.5">
                    <p className="text-[11.5px] font-medium text-warning">
                      No live window — writes will be rejected by the chain
                    </p>
                    <button
                      type="button"
                      disabled={windowState_.opening}
                      onClick={() => void windowState_.open()}
                      className="btn-hard mt-2 bg-ink px-3 py-1.5 text-[12px] font-medium text-white"
                    >
                      {windowState_.opening ? "Opening…" : "Open a bounded window"}
                    </button>
                  </div>
                )}

                <div className="mt-3 space-y-2">
                  <InfoDisclosure question="Why do authorization windows exist?">
                    <p>
                      A window is the chain-side gate for the EVM lane: a hybrid-signed
                      native message admits a bounded number of transactions to named
                      contracts with a total spend cap. Even a compromised EVM key could not
                      drain the account — the window bounds what it can do, and only while it
                      is live. The workspace opens windows targeting only the registry and
                      verifier contracts.
                    </p>
                  </InfoDisclosure>
                </div>
              </div>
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

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-ink-secondary">{label}</dt>
      <dd className={["min-w-0 text-right text-ink", mono ? "font-mono text-[11.5px]" : "font-medium"].join(" ")}>
        {value}
      </dd>
    </div>
  );
}

function ContractRow({
  name,
  address,
  deployed,
  role,
  functions,
  explorer,
}: {
  name: string;
  address: string;
  deployed: boolean | null;
  role: string;
  functions: string[];
  explorer: string | null;
}) {
  return (
    <div className="px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
          <Layers className="h-4 w-4 text-ink-secondary" strokeWidth={1.8} aria-hidden />
          {name}
        </p>
        <CheckPill
          state={deployed == null ? "unknown" : deployed ? "pass" : "fail"}
          label={deployed == null ? "Not checked" : deployed ? "Bytecode present" : "Not deployed"}
       />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-secondary">{address}</code>
        <CopyButton value={address} label={`Copy ${name} address`} />
        {explorer && (
          <a
            href={`${explorer}/address/${address}`}
            target="_blank"
            rel="noreferrer"
            className="text-[11.5px] text-info underline-offset-2 hover:underline"
          >
            Explorer
          </a>
        )}
      </div>
      <p className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">{role}</p>
      <p className="mt-1 font-mono text-[10.5px] text-ink-faint">{functions.join(" · ")}</p>
    </div>
  );
}
