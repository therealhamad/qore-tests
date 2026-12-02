# Qord

**Agreements don't end at approval.**

Qord is a multi-party agreement coordination workspace for the post-quantum
era. It records the entire lifecycle of a commercial agreement — creation,
per-participant approvals, disputes, amendments and completion — on
**QoreChain**, where every authorization is an **ML-DSA-87 (FIPS 204)**
signature verified by the chain against the participant's registered
post-quantum key, bound to **one exact agreement version**.

Qord never holds funds, verifies physical delivery, or stores confidential
documents. What it makes cryptographically provable is the question every
multi-party agreement eventually asks: **who authorized which version?**

> Built for the QoreChain ecosystem on the `qorechain-diana` testnet.
> See [AI_USAGE.md](./AI_USAGE.md) for the project's AI-native development
> disclosure.

---

## Why Qord exists

Commercial agreements fail *after* they are signed:

- Approvals happen at different times, in different systems.
- A revised quantity, price or deadline silently invalidates old approvals —
  but nothing enforces that.
- Disputes and renegotiations create ambiguity about which terms each party
  actually accepted.
- Completion is rarely linked back to the amended agreement.

Qord's answer is a version-bound lifecycle:

1. **Create** — one shared agreement; the exact terms are hashed into a
   SHAKE-256 commitment stored on-chain.
2. **Approve** — each participant independently signs the exact version with
   their own registered ML-DSA-87 key.
3. **Dispute** — any participant opens a dispute with a reason tag that is
   stored publicly on-chain.
4. **Resolve** — unanimous, nonce-bound resolution; the same dispute instance
   can never be resolved twice.
5. **Amend** — changed terms create a **new version with a new commitment**,
   and every previous approval is void. Fresh approvals are mandatory.
6. **Complete** — every participant confirms completion of the version they
   authorized.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│  Qord workspace (Next.js 15 · React 19 · TypeScript strict)      │
│  /            public landing page                                │
│  /app/*       workspace (overview, agreements, approvals,        │
│               participants, activity, network, settings)         │
│  /api/*       server routes: agreement views, actions, windows,  │
│               participants, network, wallet signing              │
└───────────────┬──────────────────────────────────────────────────┘
                │ viem / @qorechain SDKs (batched JSON-RPC)
┌───────────────▼──────────────────────────────────────────────────┐
│  QoreChain diana testnet — EVM lane (chain id 9800)              │
│  CoordinationRegistry  0xee05242670b98dee471e67e7b228e33b472eba5f│
│  PqcVerifier           0x074d47be5a5922d2c20b551c1512bf5ecbfc1a0a│
│    ├─ pqcVerify     precompile 0x0A01 — ML-DSA-87 verification   │
│    └─ pqcKeyStatus  precompile 0x0A02 — key registry lookups     │
├──────────────────────────────────────────────────────────────────┤
│  QoreChain native lane (qorechain-diana)                         │
│  · PQC key registration with proof of possession                 │
│  · Hybrid (secp256k1 + ML-DSA-87) transactions                   │
│  · Scoped EVM authorization windows (time / tx / value bound)    │
└──────────────────────────────────────────────────────────────────┘
```

### The contracts

- **`CoordinationRegistry`** — the lifecycle state machine. Stores agreement
  metadata, per-version commitments, per-participant per-version approvals,
  dispute nonces and completion confirmations. Exposes the exact
  message a participant must sign for each action (`approvalMessage`,
  `resolutionMessage`, `completionMessage`).
- **`PqcVerifier`** — verifies ML-DSA-87 signatures against the key
  registered on-chain for an address, via the `pqcVerify` precompile, and
  exposes key status via `pqcKeyStatus`.

### Version-bound signatures

Every action message is framed with QoreSign's official arbitrary-message
domain — `"qorechain-msg-v1|" + chainId + "|"` — followed by a payload that
binds: the action domain, the EVM chain id, the registry address, the
participant's address, the agreement key, the version and that version's
commitment (plus the dispute nonce for resolutions). A signature made for one
version, agreement, dispute instance or chain can never be replayed elsewhere.

### Honest data provenance

The Diana node prunes old block history. Qord labels every displayed event
with its source — `on-chain event`, `recorded at execution`, or `indexed run
record` — and never presents an indexed record as a live chain read.
Commercial values are shown only when the application-side terms record
verifies against the on-chain commitment.

---

## Repository layout

```
qore-tests/
├── backend/                 Solidity contracts and chain tooling
│   ├── contracts/           CoordinationRegistry, PqcVerifier, WindowTarget (POC)
│   ├── test/                42 Hardhat contract tests
│   ├── scripts/             deployment, participant setup, key registration,
│   │                        window management, QoreSeal POC experiment
│   └── src/qorechain/       signing, accounts, authorization-window helpers
├── frontend/                the Qord workspace (Next.js)
│   ├── src/app/             landing page (/), workspace (/app/*), API routes
│   ├── src/components/      shell, workspace, agreement and UI components
│   ├── src/lib/server/      contract reads, action pipeline, caching,
│   │                        wallet-signature verification
│   ├── src/lib/client/      identity, wallet provider, signing flow, hooks
│   ├── src/lib/shared/      pure logic shared by server and tests
│   ├── tests/               49 unit tests (node:test)
│   ├── scripts/             live lifecycle test, demo preparation
│   └── public/              product screenshots
└── AI_USAGE.md              AI-native development disclosure
```

---

## Getting started

### Prerequisites

- Node.js 20+
- A QoreChain diana testnet account with test QOR (faucet) — for deploying
  your own contracts or running participants
- The contracts in this repo are **already deployed** at the addresses above;
  deploying your own copies is optional

### Install

```bash
git clone https://github.com/therealhamad/qore-tests.git
cd qore-tests

# backend (contracts + signing infrastructure)
cd backend
npm install

# frontend (the Qord workspace)
cd ../frontend
npm install
```

### Run the workspace

```bash
cd frontend
npm run build
PORT=3003 npm run start
# → http://localhost:3003  (landing)  ·  /app  (workspace)
```

The app connects to the deployed contracts on diana by default
(`https://evm-testnet.qore.host`, EVM chain id 9800). Configuration lives in
`frontend/src/lib/server/config.ts`.

### Test

```bash
cd backend
npx hardhat test                      # 42 contract tests
npx tsx --test test/unit/*.test.ts    # 21 signing / protocol unit tests

cd ../frontend
npx tsc --noEmit                      # strict typecheck
npm test                              # 49 unit tests
npm run build                         # production build
```

### Live end-to-end (optional, costs testnet transactions)

```bash
# start the app first, then:
cd frontend
BASE_URL=http://localhost:3003 npm run test:live
# drives a COMPLETE lifecycle through the app's own HTTP endpoints on a
# fresh agreement — 29 verified steps
```

---

## The demo mode, stated plainly

Qord's target authorization model is **wallet-driven**: the participant's own
QoreX wallet signs the ML-DSA-87 agreement authorization (`signArbitrary`) and
broadcasts the EVM transaction (`eth_sendTransaction`), while the server
verifies the signature against the on-chain registered key and never signs or
broadcasts on the participant's behalf. This path is implemented and verified
— including proof that QoreSign-format signatures are accepted by the deployed
verifier — but current QoreX builds refuse `signArbitrary`, so the flow is
capability-gated.

Until wallet message signing ships, the workspace runs a **demo mode**: the
coordination service holds testnet signing keys for three demo participants
and signs on their behalf. This is disclosed in the UI (every action panel
shows which signing path is active; the header and sidebar mark demo
identities). Demo keys live in gitignored local files and are throwaway
testnet credentials.

Identity switching in the demo is a presentation affordance, not
authentication. A connected wallet address authorizes actions only after
matching a configured participant with a verified on-chain key.

---

## Security model

- **Signatures:** every agreement action carries an ML-DSA-87 signature
  verified by the chain through the `pqcVerify` precompile against the key
  registered for the signer — with proof of possession required.
- **Version binding:** signatures bind the agreement key, version, commitment,
  participant, registry and chain id. Replay across versions, agreements,
  disputes or chains fails on-chain.
- **Disputes:** resolution requires signatures from every participant over the
  current dispute nonce; each instance resolves at most once.
- **Completion:** per-version confirmations from every participant. These are
  attestations, not delivery verification.
- **Commitments:** SHAKE-256 hashes of canonical terms; the chain stores the
  hash, the application stores the record, and the UI verifies the match
  before displaying any commercial value.

### What Qord is not

- Not a payment or escrow system — no funds are held or moved by agreements.
- Not a delivery verification service — completion confirmations are
  participant attestations.
- Not confidential document storage — dispute reasons are public on-chain,
  and QoreSeal (ML-KEM-1024) was evaluated in a POC but is **not integrated**
  into the evidence workflow.
- Not quantum-proof by claim — it is built on NIST-standardized post-quantum
  algorithms (ML-DSA-87, SHAKE-256) and hybrid transaction infrastructure.

---

## Testnet facts

| | |
|---|---|
| Network | `qorechain-diana` (testnet) |
| EVM RPC | `https://evm-testnet.qore.host` |
| EVM chain id | 9800 (`0x2648`) |
| Native REST | `https://api-testnet.qore.host` |
| CoordinationRegistry | `0xee05242670b98dee471e67e7b228e33b472eba5f` |
| PqcVerifier | `0x074d47be5a5922d2c20b551c1512bf5ecbfc1a0a` |
| Precompiles | `pqcVerify` 0x0A01 · `pqcKeyStatus` 0x0A02 |

There is no verified block explorer for diana; the UI therefore shows
transaction hashes as copy-only rather than linking to an explorer.

---

## Known limitations

- Demo mode uses server-held testnet keys (disclosed in the UI).
- Wallet message signing awaits a QoreX build that ships `signArbitrary`.
- The application-side record store is file-based (suitable for the
  prototype; a production deployment would use a database).
- Write endpoints are unauthenticated — acceptable for a single-operator
  demo deployment, not for a multi-tenant service.
- Historical events older than the node's prune horizon are shown as indexed
  records, clearly labeled.
- The diana RPC serializes requests; the app mitigates with JSON-RPC batching
  and short-TTL read caches, but cold reads take seconds.

---

## Licence

MIT — see [LICENCE](./LICENCE).
