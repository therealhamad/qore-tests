# IMPLEMENTATION NOTES

Engineering decisions and gotchas discovered while building the POC. Companion to [README.md](README.md) and [TEST_RESULTS.md](TEST_RESULTS.md).

## Address derivation (the first big trap)

QoreChain unified accounts are **eth-native**: the EVM address is `keccak256(uncompressedPubKey[1:])[12:]` and the `qor1…` address is the same 20 bytes in bech32. The funded identity uses coin type 60 (`m/44'/60'/0'/0/0`), **not** the cosmos `m/44'/118'…` path. The SDK's default `directSignerFromPrivateKey`/`TxClient.connect` computes a cosmos-style address (`ripemd160(sha256(compressed))`) and therefore signs from the wrong identity; everything signs through `EthNativeSigner` instead.

- SignDoc digest on the eth-native lane: **keccak256** (v2 sign bytes on Diana — resolve with `resolveSignBytesVersion`).
- Public key type in the tx: `/cosmos.evm.crypto.v1.ethsecp256k1.PubKey` (33-byte compressed).
- Hybrid extension: ML-DSA-87 signature appended via the SDK's hybrid-signature extension; the chain verifies it against the account's **registered** PQ key. Lose the secret → the native lane is dead (BLOCKERS B-1).

## Broadcasting

The EVM RPC does not expose CometBFT `tx`/`broadcast_tx_sync`, so `cometBroadcaster()` posts to the consensus RPC (`https://rpc-testnet.qore.host`) and polls the REST tx endpoint (`/cosmos/tx/v1beta1/txs/<hash>`) for inclusion. Account info (accountNumber, sequence, signBytesVersion) comes from raw snake_case REST auth JSON (`fetchAccountInfo`).

## Units

`1 QOR = 10⁶ uqor` and `1 uqor = 10¹² wei`. EVM-side values are wei; window `maxValue` is uqor. A 1M-gas EVM call at ~2.55e11 maxFee burns ~255k uqor of window headroom — the window charges `gasLimit × maxFeePerGas` per call, not actual gas (B-4).

## Precompiles

- `0x0A01 pqcVerify(pubkey, signature, message) → bool` — never reverts; ~85k gas (25,000 + 8×len). Call it directly or through `PqcVerifier`.
- `0x0A02 pqcKeyStatus(address) → (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)` — 2,500 gas flat. ABI layout: three head words (registered, algorithmId, offset) then `possessionProven` **before** the dynamic bytes tail (length word at the offset, then pubkey data).
- ML-DSA-87 sizes: pubkey 2592, secret 4896, signature 4627 bytes.

## Contract design

- `PqcVerifier.verifyFor` = registered ∧ algorithmId==1 ∧ `possessionProven` ∧ `pqcVerify`. Skipping `possessionProven` accepts copied-public-key registrations (B-2).
- All signed messages are built inside the contract (`_framed`) so the chain is the message authority; TS builders must match byte-for-byte. Watch `abi.encodePacked(uint256)` = 32 bytes (B-6).
- `amendAgreement` needs no signature: it bumps the version and resets approvals; the new commitment is then approved by ML-DSA-87 signatures that bind the new commitment — stale approvals are structurally impossible.
- Dispute resolution (`resolveDispute`) collects **all three** participants' ML-DSA-87 signatures over the resolution message (agreement key + resume flag), demonstrating multi-party PQ quorum on-chain.

## QoreSign message framing

All agreement messages are framed `"qorechain-msg-v1|" || chainId || "|" || payload` with `chainId = "qorechain-diana"` (the native chain-id string, not the EVM number). This matches the QoreSign wallet message convention, so the same signatures a wallet user signs off-chain are the ones the contract verifies on-chain.

## QoreSeal

- Keys derive from the participant's own mnemonic (`sealSeedFromMnemonic`, index 0): ML-KEM-1024 (1568-byte public key, registered on-chain via `msg.pqc.registerKemKey`) + X25519.
- `seal` in hybrid mode; AAD binds the agreement context. Pre-encoded `EncodedMessage` values from qoreseal cannot go through cosmjs `signAndBroadcast` directly — use the SDK's `msg.pqc.registerKemKey` EncodeObject instead (that cost one failed tx round).

## Testing

- Unit tests (21) cover canonicalization, commitments, framing and PQ message construction; contract tests (19) cover the registry lifecycle and negative paths on a Hardhat-forked chain with a `PqcVerifierMock`.
- Hardhat 3: artifacts land as `artifacts/**/*.d.ts`; `rm -rf cache artifacts/contracts` forces rebuilds; tsconfig excludes the test dir (tests run via `tsx --test` / hardhat's own pipeline).
- The E2E is deliberately not mocked: every step is either a real broadcast tx, a real precompile read, or a negative control whose rejection reason is captured.
