# SECURITY NOTES

Scope: this POC's code and its use of QoreChain Diana testnet primitives. Read together with [BLOCKERS.md](BLOCKERS.md).

## Secrets handling

- **No secret material is committed.** `mnemonics.json` (24-word phrases) and `.participants.json` (mnemonics, EVM private keys, ML-DSA-87 secret keys, and post-recovery PQ keys) are gitignored. `artifacts/` holds public keys, addresses and tx hashes only.
- No secret is ever printed: logs and artifacts contain addresses, public keys, signatures and hashes, never mnemonics or private keys.
- The E2E and experiment scripts read secrets only from the local keystore at runtime.

## Post-quantum posture

- **Agreement signatures are ML-DSA-87 (FIPS 204) end to end.** There is no ECDSA fallback in the agreement path: `approve`, `resolveDispute` and `confirmCompletion` verify exclusively through `PqcVerifier` → `pqcVerify` (0x0A01) against the participant's registered ML-DSA-87 key. The classical secp256k1 key exists only for tx authentication (the hybrid tx envelope), where the chain mandates it.
- **Proof-of-possession is enforced.** `PqcVerifier.verifyFor` requires `possessionProven=true` from `pqcKeyStatus` (0x0A02). Without it, a copied-public-key registration could impersonate a participant at the contract layer (B-2).
- **Messages are domain-separated and replay-bound.** Every signed message is framed `"qorechain-msg-v1|" || chainId || "|" || payload` and binds the registry address, the signer's address, the agreement key, the version and the commitment. Cross-contract, cross-chain and cross-version replay all fail verification.
- **Version binding invalidates stale approvals.** Amending bumps the version and resets approvals; old signatures cannot approve a new commitment because the commitment is inside the signed message.

## Commitment integrity

- Commitments are SHAKE-256 over a canonicalized (sorted-key, fixed-encoding) JSON of the terms. Both parties derive the identical commitment from the terms; the chain stores only the 32-byte digest, so confidential terms stay off-chain while the commitment is publicly auditable.

## Authorization windows

- EVM txs are admitted only inside a per-account window with explicit bounds: block height, tx count, max aggregate value, and an allowlist of target addresses. The chain itself rejects out-of-window and out-of-allowlist calls (verified with a captured rejection reason). The window cap is charged `gasLimit × maxFeePerGas` per call (B-4) — size accordingly.

## QoreSeal (confidential attachments)

- Hybrid ML-KEM-1024 + X25519 sealing with AAD binding to the agreement. Verified: recipients recover plaintext; non-recipients and tampered AAD are refused. KEM public keys are registered on-chain per account.

## Known limitations / what a production system must add

1. **PQ secret management is the single biggest operational risk.** A lost ML-DSA-87 secret permanently bricks the native lane (B-1). Production needs recovery codes (`QRC1-…`), guided rotation, and write-ahead persistence.
2. `PqcVerifier` trusts the precompile's verdicts; a production deployment should pin the precompile addresses per network and handle a precompile being disabled at a hard fork.
3. The registry stores plaintext dispute reason tags; anything confidential must go through QoreSeal, not `openDispute` strings.
4. No rate limiting / pausing / upgradeability in the registry — deliberate for the POC; a production contract needs an explicit admin and upgrade policy.
5. Testnet keys only. Nothing here should ever hold real funds.
