# QoreChain Multi-Party PQ Coordination Engine — Technical POC

A working proof of concept of **multi-party commercial coordination on QoreChain Diana testnet** (`qorechain-diana`, EVM chain ID 9800), where every participant acts with their own post-quantum ML-DSA-87 key, every agreement signature is verified on-chain through the PQC precompiles, and every EVM call is admitted only inside a bounded, hybrid-signed authorization window.

**Results: [TEST_RESULTS.md](TEST_RESULTS.md)** (all phases PASS, real tx hashes) · **Issues: [BLOCKERS.md](BLOCKERS.md)** · **Security: [SECURITY.md](SECURITY.md)**

## What was proven on live Diana

1. **Phase A** — Diana connectivity + PQC precompiles (`pqcVerify` 0x0A01, `pqcKeyStatus` 0x0A02) available and behaving (positive + negative).
2. **Phase B** — 3 independent participants (buyer / supplier / logistics) from independent mnemonics, eth-native derivation, funded and balance-verified.
3. **Phase C** — ML-DSA-87 keys registered on-chain **with proof-of-possession**; `possessionProven` semantics mapped (B-2).
4. **Phase D** — Real hybrid native txs (eth_secp256k1 + ML-DSA-87 extension), locally verified (`verifyHybridTx`, positive + corrupted-byte negative) and broadcast.
5. **Phase E** — Bounded EVM authorization windows: allowlist enforced by the chain itself, rejection reason captured verbatim.
6. **Phase F/G** — Individual ML-DSA-87 agreement-commitment signatures, verified locally **and** on-chain via precompiles inside Solidity.
7. **Phase H** — `CoordinationRegistry` full lifecycle: Draft → PendingApprovals → Active → Disputed → amend → Active → Completed.
8. **Phase I** — SHAKE-256 deterministic commitments, byte-identical across runs and matching on-chain storage.
9. **Phase J** — QoreSeal (ML-KEM-1024 + X25519) confidential delivery notes: on-chain KEM key registration, seal to 2 recipients, open, negative controls.
10. **Phase K** — End-to-end scenario QC-POC-001: 100 units × 50 USDC → delivery shortfall (92/100) → dispute → amendment to 92 units / 4,600 USDC → completion. **21/21 steps, all on-chain.**

## Architecture

```
mnemonics.json ──deriveUnifiedAccount──▶ participants (EVM + qor1 + ML-DSA-87 keypair)
                                          │
        ┌─────────────────────────────────┤
        ▼ (native lane, hybrid-signed)    ▼ (EVM lane, inside windows)
MsgOpenEvmWindow, MsgRegisterPQCKey   CoordinationRegistry.sol
MsgRotatePQCKey, MsgRegisterKEMKey      ├─ createAgreement(agreementId, participants, SHAKE-256 commitment)
                                        ├─ approve(agreementKey, version, ML-DSA-87 sig)
EthNativeSigner ─ keccak256 SignDoc     ├─ amendAgreement / openDispute / resolveDispute
+ hybrid extension ─▶ CometBFT          └─ confirmCompletion(…, ML-DSA-87 sig)
broadcast_tx_sync                                  │
                                                   ▼
                                        PqcVerifier.sol → 0x0A01 pqcVerify + 0x0A02 pqcKeyStatus
                                        (requires possessionProven=true)
```

- **Message framing (QoreSign-compatible):** `"qorechain-msg-v1|" || chainId || "|" || payload`, payload binding registry address + participant + agreement key + version + commitment.
- **Commitments:** SHAKE-256 over canonicalized terms JSON.

## Layout

```
contracts/            CoordinationRegistry.sol, PqcVerifier.sol, WindowTarget.sol, interfaces/
src/qorechain/        config, client, accounts, hybrid-signing (EthNativeSigner lane + broadcaster),
                      authorization (windows), pq-signatures, hex
src/agreements/       canonicalize, commitments (SHAKE-256 + QoreSign framing), registry-client
scripts/              one script per phase (check-network → run-agreement-demo, qoreseal-experiment)
test/                 unit (21) + Hardhat contract tests (19)
artifacts/            per-phase JSON evidence (tx hashes, receipts, read-backs)
```

## Running

```bash
npm run preflight                           # §10 demo gate (read-only, run before any demo)
npx tsx scripts/check-network.ts            # Phase A
npx tsx scripts/create-participants.ts      # Phase B (needs gitignored mnemonics.json)
npx tsx scripts/register-pq-keys.ts         # Phase C
npx tsx scripts/hybrid-native-tx.ts         # Phase D
npx tsx scripts/deploy.ts                   # Phase G/H contracts
npx tsx scripts/open-authorization-windows.ts  # Phase E
npx tsx scripts/run-agreement-demo.ts       # Phases F/I/K end-to-end
npx tsx scripts/live-replay-test.ts         # §8 live on-chain replay negative test
npx tsx scripts/qoreseal-experiment.ts      # Phase J
npx tsx --test test/unit/*.test.ts          # 21 unit tests
npx hardhat test                            # 42 contract tests (37 registry + 5 parity)
npx tsc --noEmit                            # typecheck (clean)
```

Secrets: put three 24-word phrases in `mnemonics.json` as `{"buyer": …, "supplier": …, "logistics": …}` (gitignored). Testnet only — never use phrases that hold real funds.
