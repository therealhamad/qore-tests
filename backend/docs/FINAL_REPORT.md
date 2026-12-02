# Final Report — QoreChain Coordination POC Remediation

**Scope**: focused engineering remediation of the existing POC (no redesign), per the
task list §1–§13. All evidence below is from real executions on **QoreChain Diana
testnet** (EVM chain id 9800, native `qorechain-diana`) or from the local test
suites. Nothing is fabricated; every tx hash is reproducible from the artifacts.

---

## A. Changes

### Contract (`contracts/CoordinationRegistry.sol`) — all HIGH severity, all fixed
| # | Bug | Fix |
|---|-----|-----|
| 2.1 | Global `completionConfirmations` counter never reset — v2 completion inherited v1 confirmations (premature completion) | Per-version `mapping(uint32 => uint32) completionConfirmations`; completions counted per `(agreement, version)` only |
| 2.2 | Approval signatures bound only to the commitment — replayable across agreements/versions/registries/chains | `approvalMessage(agreementKey, version, participant)` binds QoreSign domain + native chainId + EVM `block.chainid` (u256be) + registry + participant + agreementKey (u256be) + version (u32be) + commitment; deterministic byte-identical TS builder in `src/agreements/commitments.ts` |
| 2.3 | Dispute resolution replayable — a resolution signature could be re-used to resolve a future dispute | `disputeNonce` incremented per `openDispute`; `resolutionMessage` binds nonce + version + commitment + chain; each nonce resolvable exactly once (`resolvedDisputeNonce` guard) |
| 2.4 | `resolveDispute(false)` set state `PendingApprovals` while `currentVersion` unchanged → permanent deadlock; disputes could not be opened from `PendingApprovals` | `resolveDispute(false)` keeps state `Disputed` (renegotiation); `resolveDispute(true)` restores `stateBeforeDispute`; `openDispute` allowed from `PendingApprovals` or `Active`; `amendAgreement` allowed from `Active` or `Disputed` |
| 2.5 | Duplicate participants allowed in `createAgreement` → self-approval completes an agreement alone | `DuplicateParticipant` error + pairwise check over buyer/supplier/logistics |

### TypeScript
- `src/agreements/commitments.ts` — new `approvalMessage` / `resolutionMessage` /
  `completionMessage` builders with `u256be` (agreement key, EVM chain id) and
  `u32be` (version, nonce) big-endian packing; QoreSign framing preserved.
- `src/qorechain/pq-signatures.ts` — `signAgreementCommitment(participant, registry,
  agreementKey, version, terms)`, `signDisputeResolution(..., disputeNonce, version,
  commitment, resumeActive)`, `signCompletionConfirmation(..., version, commitment)`.
- `src/qorechain/hybrid-signing.ts` (§3) — `registerPqcKey` now: checks full on-chain
  status (registered ∧ key match ∧ algorithmId==1 ∧ **possessionProven**) before
  deciding anything; refuses registered-but-unproven keys with an actionable
  recovery message; after broadcast clears the status cache and **re-verifies the
  full status on-chain** before reporting success.
- `src/qorechain/authorization.ts` (§5) — documented verified window semantics:
  uqor denomination, `gasLimit × maxFeePerGas` worst-case decrement (not actual gas),
  cumulative budget, empty allowlist = unrestricted targets, replacement/expiry
  behavior. No redesign; units verified against live rejections.
- `src/qorechain/config.ts` — precompile addresses lowercased for viem address checks.

### Scripts / tooling
- `scripts/rotate-pq-keys.ts` (§4) — **write-ahead persistence**: the new PQ secret is
  written (mode 0600, gitignored) BEFORE broadcast; keystore promoted atomically only
  after on-chain verification; on failure the pending file is kept with recovery
  instructions; refuses to run without `--confirm` and refuses blind rotation when the
  on-chain key doesn't match the local one (the B-1 failure mode).
- `scripts/preflight.ts` (§10, `npm run preflight`) — read-only demo gate: network +
  chain ids, precompile positive AND negative `pqcVerify` probe (throwaway keypair),
  deployed contract code presence, per-participant PQC status via the 0x0A02 precompile
  (registered ∧ algo ∧ key match ∧ possessionProven), keystore sign/verify roundtrip,
  balances, live TS⇄Solidity message-parity prefix check, next-agreement-id info.
- `scripts/live-replay-test.ts` — live on-chain replay negative test (below).
- `scripts/run-agreement-demo.ts` — updated to the new signature APIs; adds an explicit
  unanimous nonce-bound renegotiate-resolution step; byte-compares every approval
  message against the contract's `approvalMessage()`.

### Preserved (§9) — verified untouched
Diana config (chain id 9800, `evm-testnet.qore.host`, `api-testnet.qore.host`),
EthNativeSigner + custom CometBFT broadcaster workaround, QoreSign message framing
(`qorechain-msg-v1|`), SHAKE-256 commitments, ML-DSA-87 (algo id 1), canonicalization.

---

## B. Tests

| Suite | Count | Result |
|---|---|---|
| `test/unit/*.test.ts` (canonicalization + PQ signatures) | **21** | **21 pass / 0 fail** |
| `test/CoordinationRegistry.test.ts` (contract, Hardhat in-memory) | **37** | **37 pass / 0 fail** |
| `test/MessageParity.test.ts` (byte-exact TS vs Solidity) | **5** | **5 pass / 0 fail** |
| **Total local** | **63** | **63 pass / 0 fail** |
| Diana E2E lifecycle (`run-agreement-demo`) | **22 steps** | **22 ok / 0 failed** |
| Diana live replay negative test | 1 | **PASS** |
| Diana preflight | 18 checks | **PASS** |

Key new coverage in the contract suite: duplicate-participant rejection; approval
replay blocked across agreement keys, versions, registries and EVM chain ids; dispute
nonce binding, wrong-choice rejection, single-resolution enforcement; renegotiate
semantics from `Active` and from `PendingApprovals`; version-scoped completion
including the exact 2×v1 + 1×v2 scenario; stale-version completion rejection;
duplicate confirmation rejection; unproven-key rejection at `PqcVerifier.verifyFor`.
The parity suite compares raw bytes (not just signature success) for approval,
resolution and completion messages, and asserts chain-id binding inside the payload.

`tsc --noEmit` is clean.

---

## C. Diana evidence (real network)

**New deployment** (fixed contracts, `artifacts/deployment.json`):
- PqcVerifier `0x074d47be5a5922d2c20b551c1512bf5ecbfc1a0a` — tx `0xc7dc9de5f39fe83e6bc5dea45efa49ea9ecbaec7e5c6188f6bdc870fef4be5f8`
- CoordinationRegistry `0xee05242670b98dee471e67e7b228e33b472eba5f` — tx `0x2e978a595e8dbcb7a8804d133e824bde91bdd7126235daf4e10571a2f362711b`
- WindowTarget `0x59675089090fbf93f62567500ffb4fd418728f99` — tx `0xe3772837c91ff3699f7bfb7b0361717140a030136ba8cd6fe2aa7a11e8725311`
- Deployment window opened/closed by the buyer via hybrid-signed native msgs: open `B6276E3A…57E`, close `CFF12146…B10D`

**E2E lifecycle QC-POC-001** (agreement 1, `artifacts/e2e-scenario.json`, 22/22 steps):
- windows opened for all 3 participants (txs `3A9E4382…`, `5E705EFE…`, `0B9A0673…`)
- v1 commitment `0x68eef6cc…86a47` (SHAKE-256)
- buyer created agreement 1: `0x99b7a6d6…6621`
- 3× v1 approvals, each `localVerify=true` and `contractMsgMatches=true` (byte-equal
  to the contract's `approvalMessage()`) — txs `0xc6d29717…`, `0xcff871ff…`, `0x91fdacfc…`
- logistics reported delivery 92/100 → dispute opened (nonce 1): `0x79089613…`
- **unanimous nonce-bound renegotiate resolution verified on-chain** (all 3 ML-DSA
  resolution signatures): `0x06b19e7b…03acf` — state stayed `Disputed` (fix 2.4)
- amended to v2 (92 units / 4,600 USDC), commitment `0xc4e685a6…3ad4c4`: `0xecf20f01…`
- v1 approvals correctly invalidated (0 approvals at v2, `PendingApprovals`)
- 3× v2 approvals (`0x1ca33acc…`, `0x20c8cef7…`, `0xe29b97ab…`) → `Active` v2
- 3× version-scoped completion confirmations (`0xc852a4fb…`, `0xd60b0ed1…`, `0x32204ee7…`)
- final state **Completed, version 2** ✅

**Live replay test** (`artifacts/live-replay-test.json`): agreement 2 created with the
*same commitment* as agreement 1; the buyer's agreement-1 v1 approval signature
(reproduced exactly via deterministic ML-DSA signing) was submitted for agreement 2 —
**reverted** (`0x00dfd4d0…478de`), while a fresh agreement-2 signature was accepted
(`0x2794a268…36c84`). This proves fix 2.2 against the real deployed contract, not a mock.

**Preflight** (`npm run preflight`): 18/18 checks pass, including the live positive +
negative `pqcVerify` probe against precompile `0x…0a01` and full PQC status
(registered ∧ algo 1 ∧ possessionProven ∧ key match) for all three participants via
precompile `0x…0a02`.

---

## D. Remaining limitations

1. **Plaintext secrets on disk** — `.participants.json` / `mnemonics.json` /
   `.rotation-pending.json` are gitignored mode-0600 plaintext. The rotation script's
   write-ahead file follows the same pattern deliberately (no custom crypto invented);
   production must use an OS keychain or an established encrypted keystore.
2. **Rotation is still a dangerous operation** — the B-1 class of failure (lost new
   secret) is now mitigated by write-ahead persistence + verification + refusal to run
   without `--confirm`, but rotation itself remains irreversible by design.
3. **`possessionProven` semantics** — keys registered via the dashboard without
   proof-of-possession are rejected by `PqcVerifier.verifyFor`; this is a chain-level
   property we surface, not something the contract can fix.
4. **Window accounting is worst-case** — the chain decrements `gasLimit × maxFeePerGas`
   per tx, not actual gas; budgets must be sized with headroom (documented, §5).
5. **No admin/upgrade policy** — the registry is participant-governed only; a
   production deployment needs a documented upgrade/admin policy.
6. **Not a git repository** — version control should be initialized before any
   further secret-bearing work.
7. **Dispute detail is plaintext on-chain** — `openDispute` reasons are visible;
   QoreSeal (validated in phase J) is the intended channel for confidential detail.

---

## E. Verdict

**Ready for the hackathon demo: YES.**

All five contract defects are fixed and regression-covered (63/63 local tests), the
fixed contracts are deployed on Diana, the full 3-participant lifecycle — create →
approve → dispute → unanimous renegotiate-resolution → amend → re-approve → complete —
executes end-to-end on the real network (22/22 steps), signature replay across
agreements is rejected live on-chain, and `npm run preflight` gates the demo with 18
read-only checks (network, precompiles, deployments, participant key provenance,
keystore integrity, balances, message parity).

Not production-ready (by explicit scope): secret storage, admin/upgrade policy, and
key-rotation ergonomics remain the items in §D to address before real value flows
through this system.
