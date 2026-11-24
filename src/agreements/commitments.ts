import { shake256 } from "@qorechain/pqc";
import { canonicalize, type AgreementTerms } from "./canonicalize.js";

/**
 * agreementCommitment = SHAKE-256(canonicalAgreementTerms), 32 bytes.
 *
 * SHAKE-256 (FIPS 202) is the same primitive QoreChain's PQC stack uses; it is
 * NOT keccak256 (different padding — 0x1f vs 0x01 suffix — different digest).
 * The official @qorechain/pqc binding is used here so frontend and backend
 * agree byte-for-byte.
 */
export function agreementCommitment(terms: AgreementTerms): Uint8Array {
  return shake256(canonicalize(terms), 32);
}

export function commitmentHex(terms: AgreementTerms): string {
  return "0x" + Buffer.from(agreementCommitment(terms)).toString("hex");
}

/**
 * Domain separation prefixes, mirrored EXACTLY by CoordinationRegistry.sol.
 *
 * The final ML-DSA-87-signed message uses QoreSign's OFFICIAL arbitrary-message
 * framing (messagePqSignBytes):
 *
 *   "qorechain-msg-v1|" || chainId || "|" || payload
 *
 * The chainId in the framing is QoreChain's NATIVE chain id string
 * ("qorechain-diana"); the payload additionally binds the EVM block.chainid
 * (9800 on Diana) as a 32-byte big-endian integer, so a signature is bound to
 * both identifiers and cannot be replayed on another chain or deployment.
 *
 * Payloads (all fixed-width, mirrored by abi.encodePacked in Solidity):
 *
 *   approval   : APPROVAL_DOMAIN || evmChainId(u256be) || registry(20) ||
 *                participant(20) || agreementKey(u256be) ||
 *                version(u32be) || commitment(32)
 *   resolution : RESOLUTION_DOMAIN || evmChainId(u256be) || registry(20) ||
 *                participant(20) || agreementKey(u256be) ||
 *                disputeNonce(u32be) || version(u32be) ||
 *                commitment(32) || resumeFlag(u8)
 *   completion : COMPLETION_DOMAIN || evmChainId(u256be) || registry(20) ||
 *                participant(20) || agreementKey(u256be) ||
 *                version(u32be) || commitment(32)
 */
export const QORESIGN_MSG_DOMAIN = "qorechain-msg-v1|";
export const APPROVAL_DOMAIN = "qorechain-coordination-poc:v1:commitment";
export const RESOLUTION_DOMAIN = "qorechain-coordination-poc:v1:resolution";
export const COMPLETION_DOMAIN = "qorechain-coordination-poc:v1:completion";

function addr20(address: string): Uint8Array {
  const hex = address.toLowerCase().replace(/^0x/, "");
  const b = Buffer.from(hex, "hex");
  if (b.length !== 20) throw new Error(`not a 20-byte address: ${address}`);
  return new Uint8Array(b);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function u32be(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) throw new Error(`u32be out of range: ${n}`);
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, false);
  return b;
}

/** Matches Solidity `abi.encodePacked(uint256)` — always 32 bytes, big-endian. */
function u256be(n: number | bigint): Uint8Array {
  const v = BigInt(n);
  if (v < 0n || v >= 1n << 256n) throw new Error(`u256be out of range: ${n}`);
  const b = new Uint8Array(32);
  let x = v;
  for (let i = 31; i >= 0; i--) {
    b[i] = Number(x & 0xffn);
    x >>= 8n;
  }
  return b;
}

function qoreSignFramed(chainId: string, payload: Uint8Array): Uint8Array {
  return concat(utf8(QORESIGN_MSG_DOMAIN), utf8(chainId), new Uint8Array([0x7c]), payload);
}

/**
 * The exact ML-DSA-87-signed message for a participant's approval of version
 * `version` of agreement `agreementKey` (replay-bound to the agreement, the
 * version, the commitment, this registry deployment and this EVM chain):
 *
 *   "qorechain-msg-v1|" || chainId || "|" ||
 *   APPROVAL_DOMAIN || evmChainId(u256be) || registryAddress(20) ||
 *   participant(20) || agreementKey(u256be) || version(u32be) || commitment(32)
 */
export function approvalMessage(
  chainId: string,
  evmChainId: number | bigint,
  registryAddress: string,
  participantEvmAddress: string,
  agreementKey: number | bigint,
  version: number,
  commitment: Uint8Array,
): Uint8Array {
  return qoreSignFramed(
    chainId,
    concat(
      utf8(APPROVAL_DOMAIN),
      u256be(evmChainId),
      addr20(registryAddress),
      addr20(participantEvmAddress),
      u256be(agreementKey),
      u32be(version),
      commitment,
    ),
  );
}

/**
 * The exact ML-DSA-87-signed message for a unanimous dispute resolution:
 *   RESOLUTION_DOMAIN || evmChainId(u256be) || registryAddress(20) ||
 *   participant(20) || agreementKey(u256be) || disputeNonce(u32be) ||
 *   version(u32be) || commitment(32) || resumeFlag(u8: 1=resume, 0=renegotiate)
 *
 * The dispute nonce binds the signature to ONE dispute instance: signatures
 * from an earlier dispute can never resolve a later one.
 */
export function resolutionMessage(
  chainId: string,
  evmChainId: number | bigint,
  registryAddress: string,
  participantEvmAddress: string,
  agreementKey: number | bigint,
  disputeNonce: number,
  version: number,
  commitment: Uint8Array,
  resumeActive: boolean,
): Uint8Array {
  return qoreSignFramed(
    chainId,
    concat(
      utf8(RESOLUTION_DOMAIN),
      u256be(evmChainId),
      addr20(registryAddress),
      addr20(participantEvmAddress),
      u256be(agreementKey),
      u32be(disputeNonce),
      u32be(version),
      commitment,
      new Uint8Array([resumeActive ? 1 : 0]),
    ),
  );
}

/**
 * The exact ML-DSA-87-signed message for a completion confirmation:
 *   COMPLETION_DOMAIN || evmChainId(u256be) || registryAddress(20) ||
 *   participant(20) || agreementKey(u256be) || version(u32be) || commitment(32)
 */
export function completionMessage(
  chainId: string,
  evmChainId: number | bigint,
  registryAddress: string,
  participantEvmAddress: string,
  agreementKey: number | bigint,
  version: number,
  commitment: Uint8Array,
): Uint8Array {
  return qoreSignFramed(
    chainId,
    concat(
      utf8(COMPLETION_DOMAIN),
      u256be(evmChainId),
      addr20(registryAddress),
      addr20(participantEvmAddress),
      u256be(agreementKey),
      u32be(version),
      commitment,
    ),
  );
}
