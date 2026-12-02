import { pqcSign, pqcVerify, ML_DSA_87_SIGNATURE_LENGTH, ML_DSA_87_PUBLIC_KEY_LENGTH } from "@qorechain/sdk";
import { hexToBytes, type Participant } from "./accounts.js";
import { toHex } from "./hex.js";
import {
  agreementCommitment,
  approvalMessage,
  resolutionMessage,
  completionMessage,
} from "../agreements/commitments.js";
import type { AgreementTerms } from "../agreements/canonicalize.js";
import { DIANA } from "./config.js";

/**
 * Individual ML-DSA-87 agreement signatures.
 *
 * Signing is done entirely locally with the participant's own ML-DSA-87 secret
 * key (via the official @qorechain/sdk binding, deterministic FIPS-204 §3.4,
 * empty context). The secret key never leaves the participant's machine — there
 * is no server-side signing path in this POC.
 *
 * Every signed message is built by src/agreements/commitments.ts and binds:
 *   - the QoreSign framing with the native chain id ("qorechain-diana"),
 *   - the EVM block.chainid (9800) as a 32-byte big-endian integer,
 *   - the deployed registry address,
 *   - the signer's own address,
 *   - the agreement key, version, (for resolutions) the dispute nonce, and
 *     the version commitment.
 * The very same bytes are verified on-chain by CoordinationRegistry via the
 * pqcVerify precompile (0x0A01) against the participant's *registered* key
 * (fetched through pqcKeyStatus 0x0A02, requiring possessionProven), never a
 * caller-supplied key. A signature therefore cannot be replayed for another
 * agreement, version, dispute instance, registry deployment or chain.
 */

export interface ParticipantSignature {
  role: string;
  evmAddress: string;
  agreementKey: string; // decimal string
  version: number;
  commitment: string; // 0x… 32-byte commitment
  message: string; // 0x… exact signed message
  signature: string; // 0x… 4627-byte ML-DSA-87 signature
  publicKey: string; // 0x… 2592-byte public key (audit convenience)
}

/** Sign a participant's approval of `terms` for agreement `agreementKey` version `version`. */
export function signAgreementCommitment(
  participant: Participant,
  registryAddress: string,
  agreementKey: number | bigint,
  version: number,
  terms: AgreementTerms,
): ParticipantSignature {
  if (terms.version !== version) {
    throw new Error(`terms.version (${terms.version}) != approval version (${version})`);
  }
  const commitment = agreementCommitment(terms);
  const message = approvalMessage(
    DIANA.nativeChainId,
    DIANA.evmChainId,
    registryAddress,
    participant.evmAddress,
    agreementKey,
    version,
    commitment,
  );
  const signature = pqcSign(hexToBytes(participant.pqcSecretKey), message);
  if (signature.length !== ML_DSA_87_SIGNATURE_LENGTH) {
    throw new Error(`unexpected signature length ${signature.length}`);
  }
  return {
    role: participant.role,
    evmAddress: participant.evmAddress,
    agreementKey: String(agreementKey),
    version,
    commitment: toHex(commitment),
    message: toHex(message),
    signature: toHex(signature),
    publicKey: participant.pqcPublicKey,
  };
}

/**
 * Sign a dispute-resolution vote for the CURRENT dispute instance
 * (see CoordinationRegistry.resolveDispute). The nonce must be the one read
 * from the contract after the dispute was opened.
 */
export function signDisputeResolution(
  participant: Participant,
  registryAddress: string,
  agreementKey: number | bigint,
  disputeNonce: number,
  version: number,
  commitmentHexStr: string,
  resumeActive: boolean,
): string {
  const message = resolutionMessage(
    DIANA.nativeChainId,
    DIANA.evmChainId,
    registryAddress,
    participant.evmAddress,
    agreementKey,
    disputeNonce,
    version,
    hexToBytes(commitmentHexStr),
    resumeActive,
  );
  return toHex(pqcSign(hexToBytes(participant.pqcSecretKey), message));
}

/** Sign a completion confirmation for the current version. */
export function signCompletionConfirmation(
  participant: Participant,
  registryAddress: string,
  agreementKey: number | bigint,
  version: number,
  commitmentHexStr: string,
): string {
  const commitment = hexToBytes(commitmentHexStr);
  const message = completionMessage(
    DIANA.nativeChainId,
    DIANA.evmChainId,
    registryAddress,
    participant.evmAddress,
    agreementKey,
    version,
    commitment,
  );
  return toHex(pqcSign(hexToBytes(participant.pqcSecretKey), message));
}

/** Local (off-chain) verification of a participant signature. */
export function verifyAgreementCommitmentLocally(
  sig: ParticipantSignature,
  expectedAddress?: string,
): boolean {
  if (sig.signature.length !== 2 + 2 * ML_DSA_87_SIGNATURE_LENGTH) return false;
  if (sig.publicKey.length !== 2 + 2 * ML_DSA_87_PUBLIC_KEY_LENGTH) return false;
  if (expectedAddress && sig.evmAddress.toLowerCase() !== expectedAddress.toLowerCase()) {
    return false;
  }
  return pqcVerify(
    hexToBytes(sig.publicKey),
    hexToBytes(sig.message),
    hexToBytes(sig.signature),
  );
}
