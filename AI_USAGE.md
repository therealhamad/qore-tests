# AI Usage — Qord

**Statement:** Qord was built AI-native. An AI coding agent operated inside the
repository for the entirety of the project — writing code, designing tests,
debugging production issues, and producing documentation — under continuous
human direction. This document describes, honestly and in detail, what the AI
did, what the human did, how outputs were verified, and where the boundaries
sat.

---

## 1. Tools used

| Tool | Role |
|---|---|
| **AI coding agent** (terminal-based, full repository access) | Primary developer: architecture proposals, implementation, tests, debugging, refactoring, documentation, live-chain verification scripts |
| **Vision model (via the agent)** | Design review of rendered screenshots at 1440/1280/768/390 px; each visual claim cross-checked against DOM measurements before acting on it |
| **Web search & documentation lookup (via the agent)** | QoreX wallet provider documentation, QoreSign message-signing specification, EVM authorization-window reference, RPC behaviour |
| **Human** | Product direction, phase briefs, acceptance decisions, demo scenario design, submission, recording |

The agent operated with the same guardrails a human engineer would need: it
never pushed to remote without instruction, never modified deployed contracts,
never committed secret material, and was repeatedly required to **prove**
behaviour on the live testnet rather than assert it.

## 2. The human's role (what AI did not do)

- **Product definition.** Every phase began with a human brief: the product
  concept (agreement coordination, not payments), the design language
  (warm off-white, restrained neobrutalism, light theme only), the honesty
  rules (never show success before a receipt and read-back; label every datum
  with its provenance), and the scope boundary for each phase.
- **Naming and positioning.** "Qord", the tagline, the landing-page structure,
  the decision to use USD rather than USDC as the commercial denomination
  (no payment functionality exists — the denomination is display-only).
- **The demo scenario.** The 100-unit → shortfall → renegotiation → 92-unit
  narrative, the decision to prepare a Disputed-state agreement and a
  completed reference agreement, and the 3-minute cut.
- **Acceptance.** Every phase ended with a human review of the deliverable
  report and screenshots before it was committed.
- **Ethical framing.** The standing instruction that the product must never
  imply delivery verification, escrow, confidential storage, or a
  "quantum-proof" claim — enforced in UI copy, landing page, and this file.

## 3. The AI's role (phase by phase)

### Phase 1 — Application shell and agreement details
- Designed and implemented the Next.js App Router structure, design-token
  layer (`@theme` in Tailwind v4), the shell (sidebar, header, breadcrumbs,
  network indicator, identity), and the Agreement Details page.
- Built the typed server-side data layer that assembles agreement views from
  contract reads, event logs, and stored application records.

### Phase 2 — Complete agreement lifecycle
- Implemented the full lifecycle against the deployed contracts: 4-step
  creation wizard, per-participant approvals, dispute opening (category +
  public reason tag + application-side evidence note), unanimous nonce-bound
  resolution (with an on-chain `DisputeResolved` event pre-check to avoid
  burning gas on a double resolution), amendments derived from the current
  *verified* terms record, and version-scoped completion confirmations.
- Ran a 29-step live end-to-end test against Diana through the app's own HTTP
  endpoints.

### Phase 3 — Workspace pages
- Overview, Agreements registry, Approvals & Inbox, Participants directory,
  then the system pages: Activity (provenance-tiered feed), Network &
  Security (live network classification, precompile checks, PQC deep-dive,
  QoreSeal explicitly labeled *not integrated*), Settings (localStorage-backed
  preferences wired to real behaviour).

### Phase 4 — Product-wide polish
- Diagnosed a critical performance problem by measurement: the Diana RPC
  serialises requests (~1.2 s per round trip even when issued in parallel).
  The fix — one shared batched JSON-RPC client, concurrent read waves, an
  event-source hint cache for pruned agreements, and short-TTL read caches
  invalidated by every successful write — took the agreement list from ~15 s
  to instant-warm and the detail page from ~16 s to ~1.2 s.
- Replaced bare spinners with page-shaped skeletons; grouped repeated
  lifecycle events; fixed table clipping; unified the select control; raised
  touch targets to 24 px.

### Phase 5 — Functional closure
- Added a bounded transaction-receipt wait (120 s) and mapped nonce-contention
  errors to actionable messages.
- Verified the complete lifecycle live on fresh agreements, including
  concurrency behaviour: a same-participant race yields exactly one success
  and a truthful failure; different-participant races both land.
- Verified cache invalidation on every write, per-participant view isolation,
  and restart recovery.

### Phase 6 — Qord and QoreX wallet integration
- Built the public landing page and migrated the workspace to `/app/*` with
  legacy redirects.
- Implemented genuine QoreX wallet integration: provider detection by
  capability, native `enable`/`getKey` + EVM `eth_requestAccounts`,
  account-change handling that clears derived authorization, and a
  participant-matching layer that requires an on-chain-verified key.
- Implemented the wallet signing flow (sign-request → wallet signature →
  server-side verification against the **on-chain registered key** →
  wallet-broadcast transaction → receipt + read-back) for approvals and
  completion confirmations, with the server never signing or broadcasting in
  that path.
- Discovered from the official QoreX type definitions that `signArbitrary` is
  declared but **refused in current wallet builds** — the flow is therefore
  capability-gated and the UI shows an honest unsupported state instead of
  pretending a connection succeeded.

### Demo preparation
- Scripted and executed the preparation of two fresh agreements (a Disputed
  v1 with unanimous approvals, and a complete lifecycle to Completed v2) —
  21 real transactions, every one receipt-verified with state read-back.

## 4. Notable technical findings made with AI assistance

These are the discoveries an AI-accelerated workflow made practical because
the agent could measure, read source, and test hypotheses against the live
chain in minutes:

1. **RPC serialization.** Diana processes JSON-RPC requests serially (~1.2 s
   each). Parallelising calls does not help; batching them into single
   requests does. This single finding reshaped the data layer.
2. **Contract ↔ wallet signature compatibility.** The contract's messages are
   framed with QoreSign's official `qorechain-msg-v1|chainId|` domain — proven
   on-chain by signing a payload the way `signArbitrary` does and having the
   deployed `PqcVerifier.verifyWithKey` accept it. This means any wallet
   implementing QoreSign message-signing v1 can sign Qord approvals without
   contract changes.
3. **Wallet capability truth.** `signArbitrary` is present-but-refused in
   current QoreX builds (per the official type definitions). The correct
   engineering response was capability detection plus an honest
   unsupported-wallet state — not a simulated signature.
4. **The mock wallet's account model.** The QoreX test double models its
   native lane with coin-type-118 accounts, while Qord's participants are
   coin-type-60 (unified) accounts. Driving the UI with the mock therefore
   exercises the **key-mismatch rejection path** — a wallet whose key does not
   match the registered participant is refused server-side with no broadcast.
   The positive path was proven with the identical signing algorithm plus the
   mock's EVM lane holding the participant's real key.
5. **Cache correctness under writes.** Read caches are invalidated by every
   successful transaction *after* the receipt and read-back, so post-action
   views are always fresh and failed transactions never poison state.

## 5. Verification and quality practices

Every AI-written change passed through the same gates:

- **TypeScript strict** on both frontend and backend; production build clean
  at every phase boundary.
- **112 automated tests**: 49 frontend unit tests (commitment determinism
  against real on-chain hashes, lifecycle validation, activity
  classification, security-summary logic, preferences persistence, and 10
  wallet-signature-path tests including wrong-signer, stale-version,
  malformed-signature, replay and unknown-participant rejections), 21 backend
  unit tests, 42 Hardhat contract tests.
- **Live on-chain verification for every behavioural claim.** No phase report
  was accepted on assertion alone: state transitions were read back from the
  contract, receipts were confirmed, and negative paths were shown to fail
  truthfully.
- **Design review with cross-checks.** Vision-model critiques of screenshots
  were treated as hypotheses and verified against DOM measurements (one
  reported "misalignment" was disproven by measuring a 32 px padding; one
  reported "typo" was disproven by reading the DOM text). Where the vision
  model was right — a clipped table, a misaligned header — the fix was
  verified by re-measurement.
- **Honest-data discipline enforced in code review.** The agent was directed
  to never fabricate timestamps, transaction references, or activity; every
  displayed datum carries a provenance label, and missing data is shown as
  missing.

## 6. Security and secrets handling

- All signing material (participant mnemonics, EVM private keys, ML-DSA-87
  secret keys) lives in gitignored local files only. No secret was ever
  committed, printed in full, embedded in the frontend, or included in an API
  response. The AI's tooling was configured to refuse reading credential
  stores.
- The AI never broadcast a transaction without the phase's explicit mandate,
  and never modified the deployed contracts or the cryptographic protocol.
- The wallet path was designed so the **server cannot sign on behalf of a
  connected wallet**: signatures are verified against the key read fresh from
  the on-chain registry, and the verification endpoint returns calldata
  without broadcasting.

## 7. Honest assessment of the AI-native workflow

**What the workflow made faster:** the entire product — two deployed
contracts with a 42-test suite, a full-lifecycle workspace with 112 tests,
performance work grounded in measurement, and a wallet integration verified
against live chain behaviour — was built in a series of focused phases with
the AI writing effectively all of the production code and tests.

**What the AI could not do alone:** decide what the product should *be*
(the human rejected the easy "DeFi" framing in favour of coordination);
judge what claims are honest (the QoreSeal, quantum-proof, and
delivery-verification boundaries were human-imposed and are stated in the
product itself); and accept risk (every live transaction on the shared
testnet was a human-approved decision).

**Residual limitations:** the demo mode still relies on server-held testnet
keys (disclosed in the UI); the wallet signing path is dormant until QoreX
builds ship message signing; and the application-side records live in local
files rather than a database — all documented in the project's technical
notes rather than hidden.
