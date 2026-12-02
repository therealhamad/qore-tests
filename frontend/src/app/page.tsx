import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ArrowDown,
  FileSignature,
  Users,
  AlertOctagon,
  GitCommitHorizontal,
  CircleCheck,
  ShieldCheck,
  Hexagon,
} from "lucide-react";

export const metadata: Metadata = {
  title: "Qord — Agreements don't end at approval",
  description:
    "Qord gives multiple parties a shared workspace to create agreements, authorize exact versions, resolve discrepancies and confirm completion — with a verifiable lifecycle recorded on QoreChain.",
};

const NAV = [
  { label: "Product", href: "#product" },
  { label: "How it works", href: "#how-it-works" },
  { label: "Technology", href: "#technology" },
];

const PROBLEMS = [
  {
    n: "01",
    title: "Fragmented approvals",
    body: "Multiple participants need to agree, but their approvals are often scattered across disconnected systems. Nobody can see, in one place, who has authorized what.",
  },
  {
    n: "02",
    title: "Changing terms",
    body: "A revised quantity, price or deadline can make the original approval insufficient. The new terms quietly drift away from what each party actually signed.",
  },
  {
    n: "03",
    title: "Disconnected completion",
    body: "The final outcome may not be clearly linked to the agreement and its amendments. When work ends, proving which version was fulfilled becomes an argument.",
  },
];

const STAGES = [
  {
    icon: FileSignature,
    stage: "Create",
    body: "One shared agreement with exact terms — quantity, price, deadline — hashed into a commitment every participant can see.",
  },
  {
    icon: Users,
    stage: "Approve",
    body: "Each participant independently authorizes the exact version. Approval is per participant and per version — never assumed, never inherited.",
  },
  {
    icon: AlertOctagon,
    stage: "Dispute",
    body: "When delivery doesn't match the agreement, any participant opens a dispute with a reason the others can read.",
  },
  {
    icon: GitCommitHorizontal,
    stage: "Amend",
    body: "Agreed changes create a new version with a new commitment. Fresh approvals are required — old approvals never carry over.",
  },
  {
    icon: CircleCheck,
    stage: "Complete",
    body: "Every participant confirms completion of the version they authorized. The lifecycle closes with the full record intact.",
  },
];

const CAPABILITIES = [
  ["Shared agreement workspace", "All parties work from one live record, not emailed copies."],
  ["Participant-specific approvals", "Each authorization is attributable to one participant and one version."],
  ["Version-bound authorization", "Approving version 1 never approves version 2. Amendments reset the clock."],
  ["Dispute initiation and resolution", "Disputes are opened with a reason and resolved by explicit, unanimous decision."],
  ["Agreement amendments", "Changed terms produce a new version and a new commitment — the old one stays on record."],
  ["Completion confirmations", "Completion is confirmed per version by every participant, independently."],
  ["Verifiable on-chain lifecycle history", "The lifecycle is recorded on QoreChain and readable from the workspace."],
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* ------------------------------------------------ navigation */}
      <header className="sticky top-0 z-40 border-b border-line bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 lg:px-8">
          <Link href="/" className="flex items-center gap-2" aria-label="Qord home">
            <span className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-accent">
              <Hexagon className="h-4 w-4 text-ink" strokeWidth={2.4} aria-hidden />
            </span>
            <span className="text-[17px] font-semibold tracking-tight">Qord</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-7 md:flex">
            {NAV.map((n) => (
              <a
                key={n.href}
                href={n.href}
                className="text-[13px] text-ink-secondary transition-colors hover:text-ink"
              >
                {n.label}
              </a>
            ))}
          </nav>
          <Link
            href="/app"
            className="btn-hard inline-flex items-center gap-1.5 bg-ink px-3.5 py-1.5 text-[13px] font-medium text-white"
          >
            Open workspace
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          </Link>
        </div>
      </header>

      <main>
        {/* ------------------------------------------------ hero */}
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-14 lg:px-8 lg:pt-20">
          <p className="inline-flex items-center gap-2 border border-line bg-surface px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-secondary">
            <span className="h-1.5 w-1.5 rounded-full bg-accent-deep" aria-hidden />
            Built on QoreChain
          </p>
          <h1 className="mt-6 max-w-3xl text-[36px] font-semibold leading-[1.08] tracking-[-0.02em] sm:text-[52px]">
            Agreements don&apos;t end at approval.
          </h1>
          <p className="mt-4 max-w-2xl text-[19px] font-medium leading-snug text-ink sm:text-[22px]">
            Coordinate every change, dispute and commitment in one verifiable
            lifecycle.
          </p>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-ink-secondary">
            Qord is a shared workspace for the parties to a commercial
            agreement — procurement, suppliers, logistics — where every
            authorization, dispute and amendment is recorded against the exact
            version it applies to.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/app"
              className="btn-hard inline-flex items-center gap-2 bg-ink px-5 py-2.5 text-[14px] font-medium text-white"
            >
              Open workspace
              <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden />
            </Link>
            <a
              href="#how-it-works"
              className="inline-flex items-center gap-1.5 border border-line bg-surface px-5 py-2.5 text-[14px] font-medium text-ink transition-colors hover:border-ink"
            >
              See how it works
              <ArrowDown className="h-4 w-4" strokeWidth={2} aria-hidden />
            </a>
          </div>

          {/* Product proof: a real Agreement Details screen from the workspace. */}
          <figure className="mt-12 border border-line bg-surface shadow-hard-sm">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
              <p className="min-w-0 truncate font-mono text-[11px] text-ink-secondary">
                qord.app/app/agreements/1
              </p>
              <p className="hidden shrink-0 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint sm:block">
                Agreement details · live workspace
              </p>
            </div>
            <Image
              src="/app-detail.png"
              alt="Qord workspace: the Agreement Details page showing the commercial summary, participants, lifecycle timeline and version history of a completed agreement"
              width={2880}
              height={1880}
              priority
              sizes="(max-width: 1024px) 100vw, 1152px"
              className="block h-auto w-full"
            />
          </figure>
        </section>

        {/* ------------------------------------------------ problem */}
        <section id="product" className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-20">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              The problem
            </p>
            <h2 className="mt-2 max-w-2xl text-[28px] font-semibold leading-tight tracking-[-0.01em] sm:text-[34px]">
              An agreement is more than the moment it gets signed.
            </h2>
            <div className="mt-10 grid gap-10 md:grid-cols-3 md:gap-8">
              {PROBLEMS.map((p) => (
                <div key={p.n} className="border-t-2 border-ink pt-4">
                  <p className="font-mono text-[12px] text-ink-faint">{p.n}</p>
                  <h3 className="mt-2 text-[17px] font-semibold tracking-tight">
                    {p.title}
                  </h3>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-ink-secondary">
                    {p.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ how it works */}
        <section id="how-it-works" className="border-t border-line">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-20">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              How Qord works
            </p>
            <h2 className="mt-2 max-w-2xl text-[28px] font-semibold leading-tight tracking-[-0.01em] sm:text-[34px]">
              Five stages, one verifiable lifecycle.
            </h2>

            <ol className="mt-10 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
              {STAGES.map((s, i) => {
                const Icon = s.icon;
                return (
                  <li key={s.stage} className="bg-surface p-5">
                    <div className="flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center border border-line bg-canvas">
                        <Icon className="h-4 w-4 text-ink" strokeWidth={2} aria-hidden />
                      </span>
                      <span className="font-mono text-[11px] text-ink-faint">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <h3 className="mt-4 text-[15px] font-semibold tracking-tight">
                      {s.stage}
                    </h3>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-ink-secondary">
                      {s.body}
                    </p>
                  </li>
                );
              })}
            </ol>

            <p className="mt-6 max-w-2xl border border-line bg-surface px-4 py-3 text-[13px] leading-relaxed text-ink-secondary">
              <span className="font-semibold text-ink">The rule that makes it work:</span>{" "}
              an amendment creates a new version with a new commitment — and every
              participant must approve that version fresh. Approval of the old
              terms never counts for the new ones.
            </p>
          </div>
        </section>

        {/* ------------------------------------------------ capabilities */}
        <section className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-20">
            <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
                  Product
                </p>
                <h2 className="mt-2 text-[28px] font-semibold leading-tight tracking-[-0.01em] sm:text-[34px]">
                  What Qord does today.
                </h2>
                <p className="mt-4 max-w-md text-[14px] leading-relaxed text-ink-secondary">
                  Every capability below is implemented and running against the
                  QoreChain Diana testnet — this is the shipped product, not a
                  roadmap.
                </p>
              </div>
              <ul className="divide-y divide-line border-y border-line">
                {CAPABILITIES.map(([title, body]) => (
                  <li key={title} className="grid gap-1 py-4 sm:grid-cols-[240px_1fr] sm:gap-6">
                    <p className="text-[14px] font-semibold tracking-tight text-ink">
                      {title}
                    </p>
                    <p className="text-[13px] leading-relaxed text-ink-secondary">
                      {body}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ technology */}
        <section id="technology" className="border-t border-line">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-20">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
              Technology
            </p>
            <h2 className="mt-2 max-w-2xl text-[28px] font-semibold leading-tight tracking-[-0.01em] sm:text-[34px]">
              Built for verifiable coordination.
            </h2>
            <div className="mt-10 grid gap-px border border-line bg-line md:grid-cols-2">
              {[
                [
                  "QoreChain Diana testnet",
                  "The agreement lifecycle runs as Solidity contract state on QoreChain's public testnet (EVM chain ID 9800) — create, approve, dispute, amend and complete are real transactions.",
                ],
                [
                  "Post-quantum participant keys",
                  "Every participant registers an ML-DSA-87 (FIPS 204) key on-chain with proof of possession. Agreement approvals are individual ML-DSA-87 signatures, verified by the chain through the pqcVerify precompile.",
                ],
                [
                  "SHAKE-256 commitments",
                  "The exact commercial terms are hashed into a commitment stored on-chain. The workspace displays commercial values only when the off-chain record verifies against that commitment.",
                ],
                [
                  "Version-bound signatures",
                  "Each signature binds the agreement key, the version number and that version's commitment — a signature made for one version can never authorize another.",
                ],
                [
                  "Native and EVM lanes",
                  "Agreement state lives on the EVM lane; participant key registration and bounded EVM authorization windows use QoreChain's native lane. Both are part of the running system.",
                ],
                [
                  "Hybrid signing infrastructure",
                  "QoreChain transactions carry a classical secp256k1 signature plus an ML-DSA-87 signature. Qord is built on this hybrid infrastructure end to end.",
                ],
              ].map(([title, body]) => (
                <div key={title} className="bg-surface p-5">
                  <h3 className="flex items-center gap-2 text-[14px] font-semibold tracking-tight">
                    <ShieldCheck className="h-4 w-4 text-ink" strokeWidth={2} aria-hidden />
                    {title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
                    {body}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-6 max-w-3xl border border-line bg-surface px-4 py-3 text-[12.5px] leading-relaxed text-ink-secondary">
              <span className="font-semibold text-ink">Honest boundaries.</span>{" "}
              Qord records and coordinates the agreement lifecycle; it does not
              verify physical delivery, hold payments in escrow, or provide
              confidential document storage. QoreSeal — QoreChain&apos;s sealed
              data infrastructure — is available on the network but is not
              integrated into Qord&apos;s evidence workflow yet. Qord runs on
              hybrid post-quantum infrastructure; no system is claimable as
              &quot;quantum-proof&quot;.
            </p>
          </div>
        </section>

        {/* ------------------------------------------------ final CTA */}
        <section className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-5 py-16 lg:px-8 lg:py-24">
            <div className="panel-hard bg-accent px-6 py-10 sm:px-12 sm:py-14">
              <h2 className="max-w-xl text-[30px] font-semibold leading-tight tracking-[-0.01em] sm:text-[38px]">
                Make every version count.
              </h2>
              <p className="mt-3 max-w-lg text-[15px] leading-relaxed text-ink">
                Bring participants, approvals and agreement changes into one
                verifiable lifecycle.
              </p>
              <Link
                href="/app"
                className="btn-hard mt-8 inline-flex items-center gap-2 bg-ink px-6 py-3 text-[14px] font-medium text-white"
              >
                Explore Qord
                <ArrowRight className="h-4 w-4" strokeWidth={2} aria-hidden />
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* ------------------------------------------------ footer */}
      <footer className="border-t border-line">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:grid-cols-3 lg:px-8">
          <div>
            <p className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              <span className="flex h-6 w-6 items-center justify-center rounded-[5px] bg-accent">
                <Hexagon className="h-3.5 w-3.5 text-ink" strokeWidth={2.4} aria-hidden />
              </span>
              Qord
            </p>
            <p className="mt-2 text-[12.5px] text-ink-secondary">
              Agreement coordination workspace. Built on QoreChain.
            </p>
          </div>
          <nav aria-label="Footer">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Product
            </p>
            <ul className="mt-2 space-y-1.5 text-[13px]">
              {NAV.map((n) => (
                <li key={n.href}>
                  <a href={n.href} className="text-ink-secondary transition-colors hover:text-ink">
                    {n.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-faint">
              Workspace
            </p>
            <ul className="mt-2 space-y-1.5 text-[13px]">
              <li>
                <Link href="/app" className="text-ink-secondary transition-colors hover:text-ink">
                  Open workspace
                </Link>
              </li>
              <li>
                <Link href="/app/agreements" className="text-ink-secondary transition-colors hover:text-ink">
                  Agreements
                </Link>
              </li>
              <li>
                <Link href="/app/network" className="text-ink-secondary transition-colors hover:text-ink">
                  Network &amp; Security
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-line">
          <p className="mx-auto max-w-6xl px-5 py-4 text-[11.5px] leading-relaxed text-ink-secondary lg:px-8">
            Qord runs on the QoreChain Diana testnet (EVM chain ID 9800). Testnet
            only — agreement records are public testnet data and no real value is
            at stake.
          </p>
        </div>
      </footer>
    </div>
  );
}
