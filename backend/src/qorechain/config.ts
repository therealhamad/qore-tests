/**
 * Diana testnet configuration and precompile addresses.
 *
 * Sources (verified against live chain in scripts/check-network.ts):
 * - docs.qorechain.io/sdk/reference/network/ — endpoints, chain ids
 * - docs.qorechain.io/developer-guide/evm-precompiles/ — precompile addresses
 */
export const DIANA = {
  /** Cosmos-SDK chain id */
  nativeChainId: "qorechain-diana",
  /** EVM chain id */
  evmChainId: 9800,
  rest: process.env.QORE_REST_URL ?? "https://api-testnet.qore.host",
  rpc: process.env.QORE_RPC_URL ?? "https://rpc-testnet.qore.host",
  evmRpc: process.env.QORE_EVM_RPC_URL ?? "https://evm-testnet.qore.host",
  /** Base denom: 1 QOR = 10^6 uqor */
  denom: "uqor",
  bech32Prefix: "qor",
} as const;

/** pqcVerify precompile — ML-DSA-87 signature verification (active on Diana). */
export const PQC_VERIFY_PRECOMPILE =
  "0x0000000000000000000000000000000000000a01" as const;
/** pqcKeyStatus precompile — registered ML-DSA key lookup (active on Diana). */
export const PQC_KEY_STATUS_PRECOMPILE =
  "0x0000000000000000000000000000000000000a02" as const;

/** ML-DSA-87 (FIPS 204) sizes, per QoreSign spec + @qorechain/sdk constants. */
export const ML_DSA_87 = {
  publicKeyLength: 2592,
  secretKeyLength: 4896,
  signatureLength: 4627,
  seedLength: 32,
} as const;

/**
 * Domain separation prefix for individual agreement-commitment signatures.
 *
 * The signed message is exactly:
 *   COMMITMENT_DOMAIN || evmAddress(20 bytes) || commitment(32 bytes)
 *
 * The same bytes are signed off-chain with ML-DSA-87 (SDK `pqcSign`,
 * deterministic, empty context) and verified on-chain by CoordinationRegistry
 * through the pqcVerify precompile. Keeping the frame simple and fixed-length
 * means the contract can rebuild it with `abi.encodePacked`.
 */
export const COMMITMENT_DOMAIN = "qorechain-coordination-poc:v1:commitment";

/** Where the local (gitignored) participant keystore lives. */
export const PARTICIPANTS_FILE = process.env.PARTICIPANTS_FILE ?? ".participants.json";

export const ROLES = ["buyer", "supplier", "logistics"] as const;
export type Role = (typeof ROLES)[number];
