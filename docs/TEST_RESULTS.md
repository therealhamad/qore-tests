# TEST RESULTS — Multi-Party Post-Quantum Coordination Engine on QoreChain Diana

**Network:** `qorechain-diana` (EVM chain ID 9800) · EVM RPC `https://evm-testnet.qore.host` · REST `https://api-testnet.qore.host`
**Run date:** 2026-11-23 · **All transactions below are real, broadcast to Diana and included on-chain.**

Overall: **10 of 10 engineering questions answered PASS**, with one operational incident (PQ key loss during rotation) fully documented in [BLOCKERS.md](BLOCKERS.md) and recovered from.

---

## Phase A — Network & precompile availability — 8/8 PASS

`scripts/check-network.ts` → `artifacts/network-check.json`

| Check | Result |
|---|---|
| EVM RPC reachable, chain ID | `0x2648` (9800) ✅ |
| Native REST reachable, chain ID | `qorechain-diana` ✅ |
| Active precompiles at genesis/config | `0x0901`, `0x0C01`, `0x0a01`, `0x0a02` ✅ |
| `pqcKeyStatus` (0x0A02) query | returns registered/algo/pubkey/possessionProven ✅ |
| `pqcVerify` (0x0A01) positive | `true` for a real ML-DSA-87 signature ✅ |
| `pqcVerify` negative (corrupted sig) | `false`, never reverts ✅ |

## Phase B — Participants — PASS (with a documented incident + recovery)

`scripts/create-participants.ts` → `artifacts/participants.public.json`

- Three independent participants (buyer / supplier / logistics) derived from independent 24-word mnemonics via SDK-canonical `deriveUnifiedAccount` (coin type 60, eth-native).
- Balances verified via REST (`buyer 99.055 QOR, supplier 49.055 QOR, logistics 50 QOR`; 1 QOR = 10⁶ uqor = 10¹² wei).
- **Incident:** the first buyer/supplier pair lost their ML-DSA-87 secrets during a key rotation (see BLOCKERS.md B-1). Both roles were replaced by freshly derived, independently funded accounts; `artifacts/participant-recovery.json` has the funding, registration and sanity tx hashes.

Final participant set (post-recovery, used for phases C–K):

| Role | EVM address | qor1 address |
|---|---|---|
| buyer | `0xf69bA366e2fF32497662b987983D31239DC07203` | `qor176d6xehzlueyjanzhxres0f3ywwuqusrtte9u2` |
| supplier | `0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D` | `qor1pj6r23z7dkxw8m67caxe2aksmh2dv0qamc25sl` |
| logistics | `0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D` | `qor1p846eh7a4gx2mxhwcnq0lw5qkg4vgucd2nstfu` |

## Phase C — ML-DSA-87 key registration with proof-of-possession — PASS

`scripts/register-pq-keys.ts` → `artifacts/key-registration.json`, `artifacts/pq-key-rotation.json`, `artifacts/participant-recovery.json`

- Buyer/supplier (original wallets): registered by the QoreX dashboard — key bytes match the locally derived canonical key, but **`possessionProven=false`** (registered without a PoP signature; pre-v3.2.4 style).
- Logistics: registered by us with **proof-of-possession** → `possessionProven=true` (registration tx `0EEF7484…16D5`).
- **Key finding:** the 0x0A02 precompile exposes `possessionProven`, and it is `false` exactly for dashboard-registered keys that never signed a PoP. A contract that skips this check accepts a copied-public-key attacker. Our `PqcVerifier` requires `possessionProven=true`.
- Rotation with PoP (`MsgRotatePQCKey`, dual-signed by old+new key) was exercised for real: buyer `E651EC4E…D8E6`, supplier `5B67D167…CAEEC` — the chain flipped `possessionProven` to `true` (BLOCKERS.md B-1 documents the secret-loss incident that followed).

## Phase D — Hybrid native transactions (secp256k1 + ML-DSA-87) — PASS

`scripts/hybrid-native-tx.ts` → `artifacts/hybrid-transactions.json`

For **each** of the three participants:

| Step | Result |
|---|---|
| Sign MsgSend with v2 hybrid sign-bytes (keccak256 SignDoc, eth_secp256k1 + ML-DSA-87 extension) | ✅ |
| Local `verifyHybridTx` (full binding: chainId, accountNumber, classical+PQ keys) | `valid=true` ✅ |
| Negative control: one corrupted byte in the signature | `corruptedRejected=true` ✅ |
| Broadcast exact signed bytes via CometBFT `broadcast_tx_sync`, inclusion confirmed | ✅ (~188k gas each) |

Latest hashes: buyer `6B470C88…DD381`, supplier `CF1B2569…`, logistics `52B135D6…`.

## Phase E — Bounded EVM authorization windows — PASS

`scripts/open-authorization-windows.ts` → `artifacts/evm-windows.json`

- Each participant opened a window **hybrid-signed on the native lane** (600 blocks / 8 txs / 500,000 uqor / allowedTargets=[WindowTarget]) and the window state was read back live from the chain (`found=true live=true`).
- Allowed-target EVM txs: admitted, `status=success` (gas 60,000 each).
- **Unauthorized-target negative test:** the chain refused the tx with an explicit reason, captured verbatim:

  > `EVM authorisation window for qor1tqcq… does not admit this transaction: the window does not list 0x…dEaD as an allowed recipient`

- Window closure/revocation confirmed (`found=false live=false` after expiry/close).

## Phase F — Individual ML-DSA-87 agreement-commitment signatures — PASS

`src/qorechain/pq-signatures.ts`, exercised end-to-end in phase K.

- Every approval, dispute and completion confirmation is an **individual ML-DSA-87 signature** made by the participant's own key over the QoreSign-framed message `"qorechain-msg-v1|" || "qorechain-diana" || "|" || payload`.
- Each signature was verified twice: locally (`verifyAgreementCommitmentLocally`) and **on-chain through the pqcVerify precompile** inside the registry contract.
- Cross-check: the contract's own `approvalMessage()` view returned byte-identical messages to the TS builder (`contractMsgMatches=true` for all three participants, both versions).

## Phase G — Solidity verification via precompiles — PASS

`contracts/PqcVerifier.sol` (deployed `0x074d47be5a5922d2c20b551c1512bf5ecbfc1a0a`)

- `verifyFor(address, signature, message)`: calls 0x0A01 `pqcVerify`, checks the registered key matches the signer's, algorithm id = 1 (ML-DSA-87), and **`possessionProven=true` from 0x0A02**.
- Real on-chain verification: all 9 approvals + 3 completions in phase K passed through this path. A wrong signature reverts `SignatureInvalid` (observed during the u32/u256 message-encoding bugfix — the contract rejected the bad message exactly as designed).

## Phase H — `CoordinationRegistry` agreement lifecycle — PASS

Deployed `0xee05242670b98dee471e67e7b228e33b472eba5f` → `artifacts/deployment.json`

- Hardhat contract tests: **19/19 passing** (`test/CoordinationRegistry.test.ts`), including negative paths (wrong signer, wrong version, duplicate approve, non-participant).
- State machine verified live: `Draft → PendingApprovals → Active → Disputed → (amend) PendingApprovals → Active → Completed`.

## Phase I — SHAKE-256 deterministic commitments — PASS

`src/agreements/commitments.ts`

- Commitment = SHAKE-256 (XOF, 32-byte output) over a canonical JSON encoding of the terms (sorted keys, fixed integer encodings).
- Deterministic: re-running the demo reproduces the identical commitment bytes; the TS commitment matched the on-chain stored `bytes32` for both versions (`0x68eef6cc…86a47` v1, `0xc4e685a6…ad4c4` v2).
- Unit tests: **21/21 passing** (`npx tsx --test test/unit/*.test.ts`).

## Phase J — QoreSeal experiment — PASS

`scripts/qoreseal-experiment.ts` → `artifacts/qoreseal-experiment.json`

- Each participant derived a QoreSeal keypair (ML-KEM-1024 + X25519) from their own mnemonic and **registered the ML-KEM key on-chain** (real txs, e.g. buyer `12C32C3F…`).
- Buyer sealed a 164-byte confidential delivery note to supplier + logistics: hybrid mode envelope, 3,548 bytes, AAD binds the agreement key.
- Both recipients opened it and recovered byte-identical plaintext.
- Negative controls: a non-recipient is refused (`no entry for this key`); a tampered AAD is refused (`payload does not authenticate`).

## Phase K — End-to-end three-participant scenario — PASS (21/21 steps)

`scripts/run-agreement-demo.ts` → `artifacts/e2e-scenario.json` (agreement key 4)

Scenario QC-POC-001: 100 units × 50 USDC → delivery shortfall → dispute → amendment to 92 units / 4,600 USDC → completion.

| # | Step | Evidence |
|---|---|---|
| 0 | Windows opened for all 3 (hybrid-signed) | `A9DB35CE…`, `7D01AEA5…`, `345960BE…` |
| 1 | v1 commitment (SHAKE-256) | `0x68eef6cc…86a47` |
| 2 | Buyer creates agreement | tx `0x9f86fb42…1f87d` |
| 3–5 | 3 × ML-DSA-87 approvals v1 (local + on-chain verified) | `0x3b70e801…`, `0x045d1791…`, `0x0f0c72b7…` |
| 6 | State = Active v1 | read-back |
| 7 | Logistics reports 92/100 delivered | tx `0xd84c6ea3…ea73e70` |
| 8–9 | State = Disputed | read-back |
| 10–11 | Amend to v2 (92 units / 4,600 USDC) | tx `0x68945ba0…8c82ffd` |
| 12 | v1 approvals invalidated (approvals=0, version=2) | read-back |
| 13–15 | 3 × ML-DSA-87 approvals v2 | `0x33b34632…`, `0x1a16201b…`, `0xd582a8b5…` |
| 16 | State = Active v2 | read-back |
| 17–19 | 3 × completion confirmations | `0x9a920797…`, `0xea50f1ef…`, `0xf7f83f30…` |
| 20 | **State = Completed v2** | read-back |

Every EVM call in the lifecycle was admitted only inside the sender's bounded window; every agreement signature was an individual ML-DSA-87 signature verified on-chain via the precompiles.

---

## Final engineering verdict

**The architecture works end-to-end on the live testnet.** Multi-party coordination with per-party post-quantum keys, hybrid-signed native transactions, bounded EVM authorization windows, on-chain ML-DSA-87 verification via precompiles, deterministic SHAKE-256 commitments, a full agreement lifecycle including dispute and amendment, and post-quantum confidential attachments (QoreSeal) all function as designed — with real transaction hashes as evidence, no mocked results, and no ECDSA substitution anywhere in the agreement-signature path.

Caveats that matter for productionization are listed in [BLOCKERS.md](BLOCKERS.md); the most important is operational: **an ML-DSA-87 secret that is lost cannot be recovered, and losing it bricks the account's native lane** (we experienced this, recovered by replacing the accounts, and documented the exact failure mode).
