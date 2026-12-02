import {
  deriveUnifiedAccount,
  generatePqcKeypair,
  type UnifiedAccount,
} from "@qorechain/sdk";
import { addressFromBytes } from "@qorechain/qoresign";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { PARTICIPANTS_FILE, ROLES, type Role } from "./config.js";
import { toHex } from "./hex.js";

/**
 * A POC participant. One secp256k1 key renders as a `qor1…` native address and
 * a `0x…` EVM address, plus an ML-DSA-87 keypair (fresh random for
 * user-supplied keys; canonical-derived for mnemonic-created accounts).
 *
 * SECURITY: `privateKey` and `pqc.secretKey` are demo secrets for
 * throwaway testnet accounts. They live ONLY in the gitignored participants
 * file and are never printed. Production key management (QoreX wallet,
 * hardware, HSM) is out of POC scope — see docs/SECURITY.md.
 */
export interface Participant {
  role: Role;
  mnemonic?: string; // present only for mnemonic-created participants
  privateKey: string; // 0x… 32-byte secp256k1 (eth-native path m/44'/60'/0'/0/0)
  publicKey: string; // 0x… 33-byte compressed secp256k1
  evmAddress: string; // 0x… checksummed
  qorAddress: string; // qor1… bech32 (same 20 bytes)
  pqcPublicKey: string; // 0x… 2592-byte ML-DSA-87 public key
  pqcSecretKey: string; // 0x… 4896-byte ML-DSA-87 secret key (DEMO SECRET)
}

export interface ParticipantFile {
  createdAt: string;
  participants: Participant[];
}

/**
 * Create one participant from a user-supplied raw EVM private key (0x…).
 * The ML-DSA-87 keypair is freshly generated (independent of the classical
 * key) — registration and proof-of-possession happen in Phase C.
 */
export async function participantFromPrivateKey(
  role: Role,
  evmPrivateKey: string,
): Promise<Participant> {
  const pk = hexToBytes(evmPrivateKey);
  if (pk.length !== 32) throw new Error(`private key for ${role} is not 32 bytes`);
  const { privateKeyToAccount } = await import("viem/accounts");
  const account = privateKeyToAccount(`0x${Buffer.from(pk).toString("hex")}` as `0x${string}`);
  const kp = generatePqcKeypair();
  return {
    role,
    privateKey: `0x${Buffer.from(pk).toString("hex")}`,
    publicKey: account.publicKey,
    evmAddress: account.address,
    qorAddress: addressFromBytes(new Uint8Array(Buffer.from(account.address.slice(2), "hex"))).bech32,
    pqcPublicKey: toHex(kp.publicKey),
    pqcSecretKey: toHex(kp.secretKey),
  };
}

/**
 * Create one participant from a 12/24-word BIP-39 recovery phrase (the
 * QoreChain wallet dashboard does not expose raw private keys). The unified
 * account derivation is SDK-canonical (eth-native path); the resulting
 * addresses are verified against on-chain balances before use.
 */
export async function participantFromMnemonic(
  role: Role,
  mnemonic: string,
): Promise<Participant> {
  const acc: UnifiedAccount = await deriveUnifiedAccount(mnemonic.trim(), 0);
  return {
    role,
    mnemonic: mnemonic.trim(),
    privateKey: acc.privateKey,
    publicKey: acc.publicKey,
    evmAddress: acc.evm,
    qorAddress: acc.cosmos,
    pqcPublicKey: toHex(acc.pqc.publicKey),
    pqcSecretKey: toHex(acc.pqc.secretKey),
  };
}

export function hexToBytes(hex: string): Uint8Array {
  return new Uint8Array(Buffer.from(strip0x(hex), "hex"));
}

export function strip0x(hex: string): string {
  return hex.startsWith("0x") ? hex.slice(2) : hex;
}

/** Load all participants from the local keystore (or throw with guidance). */
export async function loadParticipants(): Promise<Participant[]> {
  let raw: string;
  try {
    raw = await readFile(PARTICIPANTS_FILE, "utf8");
  } catch {
    throw new Error(
      `No participant keystore at ${PARTICIPANTS_FILE}. Run: npm run participants:create`,
    );
  }
  return (JSON.parse(raw) as ParticipantFile).participants;
}

export function byRole(participants: Participant[], role: Role): Participant {
  const p = participants.find((x) => x.role === role);
  if (!p) throw new Error(`Participant role '${role}' not found`);
  return p;
}

export async function saveParticipants(file: ParticipantFile): Promise<void> {
  await writeFile(PARTICIPANTS_FILE, JSON.stringify(file, null, 2) + "\n");
  await mkdir("artifacts", { recursive: true });
  // Public summary (addresses only, no secrets) for the repo.
  const summary = {
    createdAt: file.createdAt,
    participants: file.participants.map((p) => ({
      role: p.role,
      evmAddress: p.evmAddress,
      qorAddress: p.qorAddress,
      pqcPublicKey: p.pqcPublicKey,
    })),
  };
  await writeFile(
    "artifacts/participants.public.json",
    JSON.stringify(summary, null, 2) + "\n",
  );
}

export async function readParticipantFile(): Promise<ParticipantFile | null> {
  try {
    return JSON.parse(await readFile(PARTICIPANTS_FILE, "utf8")) as ParticipantFile;
  } catch {
    return null;
  }
}

export { ROLES };
