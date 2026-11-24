# BLOCKERS & FINDINGS

Issues encountered during the POC, ordered by severity. Each entry states the impact, the root cause, and the status.

---

## B-1 (HIGH, resolved with account replacement) — PQ key rotation lost the new ML-DSA-87 secret, bricking the native lane

**What happened.** To fix `possessionProven=false` on the dashboard-registered buyer/supplier keys, we ran a real `MsgRotatePQCKey` (dual-signed by old+new key, hybrid-signed tx). Both rotations were **accepted on-chain** (`possessionProven` flipped to `true`). The script then crashed on a keystore-shape bug (`keystore[role]` vs `keystore.participants[]`) **after broadcast but before persisting the new secret keys**. The new PQ secrets existed only in process memory and are unrecoverable.

**Impact.** QoreChain verifies every native tx's hybrid extension against the *currently registered* PQ key. With the registered secret lost, any native tx from those accounts fails:

> `PQC signature verification failed for qor1tqcq…: hybrid PQC signature verification failed`

Rotation out of the lost key is impossible (the rotation tx itself must be hybrid-signed with the registered key). The accounts keep a working EVM lane but can never open new EVM windows or sign PQ messages again.

**Resolution for the POC.** Both roles were replaced by freshly derived accounts funded on-chain by logistics (`artifacts/participant-recovery.json`); the E2E ran clean on the recovered set.

**Lessons (must-fix for production):**
1. Persist a new PQ secret (or its recovery code, `QRC1-…`) **before** broadcasting the rotation tx — write-ahead, not write-after.
2. The SDK's `rotatePqcKeyMsgFromMnemonic` avoids the problem entirely by deriving both keys from the mnemonic; prefer it over fresh random keys.
3. QoreX/dashboard wallets should expose a rotation flow so users never hand-roll this.

**Status:** mitigated for the POC; operational hazard remains open for the product.

---

## B-2 (HIGH for production, correct-by-design for the POC) — Dashboard-registered PQ keys have `possessionProven=false`

**Finding.** `pqcKeyStatus` (0x0A02) reports `possessionProven=false` for keys registered by the QoreX dashboard without a proof-of-possession signature, and `true` for keys registered with a PoP (our registration, and any rotation). Verified on live Diana for all three original participants.

**Why it matters.** Without the PoP flag, an attacker who copies a victim's *public* PQ key onto their own account can produce valid `pqcVerify` results for messages they choose (they hold the matching secret? no — but they can replay signatures?). The concrete attack this closes: registering someone else's public key and then getting the contract to accept signatures lifted from public, replayable contexts. Contracts that skip `possessionProven` are exploitable; the docs call this out and our `PqcVerifier` enforces it.

**Impact on the POC.** The original buyer/supplier could not pass `PqcVerifier.verifyFor` until their keys carried a PoP (rotation, then the B-1 incident). Any production integration must either (a) register keys with PoP from day one, or (b) treat `possessionProven=false` as "unproven identity" in contract logic.

**Status:** documented; behavior is correct and security-positive.

---

## B-3 (MEDIUM) — EVM-lane signing is not exposed by the SDK's TxClient for eth-native accounts

**Finding.** `directSignerFromPrivateKey` / `TxClient.connect` compute a cosmos-style address (`ripemd160(sha256(compressed))`) that does not match the funded eth-native identity (`keccak256(uncompressed[1:])[12:]`). Using the default path signs from an address that holds no funds and no window.

**Workaround (implemented).** All native signing goes through the SDK's `EthNativeSigner` lane (keccak256 SignDoc, `/cosmos.evm.crypto.v1.ethsecp256k1.PubKey`, ML-DSA-87 hybrid extension) with a custom CometBFT broadcaster (`broadcast_tx_sync` + REST polling), because the EVM RPC does not expose CometBFT `tx`. Sign-bytes version must be resolved explicitly (`v2` on Diana).

**Status:** worked around in `src/qorechain/hybrid-signing.ts`; the SDK should offer a first-class eth-native direct signer.

---

## B-4 (MEDIUM) — Window decrement model: `maxValue` is charged `gasLimit × maxFeePerGas`, not actual gas

**Finding.** Opening a window reserves `gasLimit × maxFeePerGas` per call against `maxValue`. Our first deployment attempt failed because the window was sized from *estimated* gas; it needed 2× headroom (24M gas × maxFee × 2). Underestimating `maxValue` strands a flow mid-lifecycle (observed as the generic viem error before we extracted the chain's reason).

**Status:** worked around by sizing windows from `estimateFeesPerGas().maxFeePerGas` with explicit headroom; the E2E sized 12 txs × 1M gas = 5M uqor.

---

## B-5 (LOW) — viem wraps node rejections opaquely

**Finding.** `eth_sendRawTransaction` rejections arrive as `TransactionExecutionError: Missing or invalid parameters.` with the real reason buried in `cause.details` (an `RpcRequestError`).

**Status:** fixed by walking the `cause` chain and extracting the `EVM authorisation window…` sentence; the raw on-chain rejection text is now preserved in `artifacts/evm-windows.json`.

---

## B-6 (LOW) — Solidity `abi.encodePacked(uint256)` vs 4-byte encodings

**Finding.** The TS message builders originally packed `agreementKey` as uint32-BE (4 bytes) while Solidity packs `uint256` as 32 bytes, so completion/resolution signatures failed on-chain with `SignatureInvalid` (approvals matched because their message has no agreementKey).

**Status:** fixed — TS now uses a 32-byte big-endian encoding (`u256be`) for agreementKey; unit + contract tests updated and green. A good demonstration that the precompile verification catches message-format drift.

---

## B-7 (LOW) — REST gaps and quirks

- Single-denom bank balance route returns `code 12 Not Implemented`; balances must be listed and filtered for `uqor` (`getUqorBalance` helper).
- `RestClient` has `getPqcAccount` (not `getAccount`) and no `getTx`; tx lookup is `rest.get("/cosmos/tx/v1beta1/txs/<hash>")`.
- `verifyHybridTx` requires the full binding (`chainId`, `accountNumber`, `classicalPublicKey`, PQ key) and `classicalKeyType: "eth_secp256k1"`; defaults fail verification.

**Status:** all worked around in `src/qorechain/`.

---

## B-8 (INFO) — `mnemonics.json` handling

Participants come from user-provided 24-word phrases (the dashboard does not expose raw private keys). The file is gitignored; derivation is SDK-canonical coin-type-60. The B-1 recovery generated fresh mnemonics for buyer/supplier — they live only in the gitignored keystore.
