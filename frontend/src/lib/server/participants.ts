/**
 * Participant directory: who is configured in this workspace, their live
 * cryptographic identity status, and their involvement across agreements.
 *
 * Roles are NOT global: a participant's role is per-agreement (application-side
 * labels verified against commitments). The directory lists every role a
 * participant holds across known agreements, with their live approval and
 * completion status per agreement.
 *
 * Never exposes private keys, mnemonics or raw keystore contents.
 */
import { createHash } from "node:crypto";
import type { Address } from "viem";
import { loadParticipants } from "./keystore";
import { pqcKeyStatus, hasApproved, hasConfirmed } from "./registry";
import { getAgreementSummaries } from "./agreement";
import type { ParticipantDirectoryEntry, ParticipantAgreementRole } from "../types";

export type { ParticipantDirectoryEntry, ParticipantAgreementRole };

export async function getParticipantsDirectory(): Promise<
  ParticipantDirectoryEntry[]
> {
  const keystore = await loadParticipants();
  const agreements = await getAgreementSummaries(null);

  return Promise.all(
    keystore.map(async (p) => {
      const addressLower = p.evmAddress.toLowerCase();
      const pqc = await pqcKeyStatus(p.evmAddress as Address);

      // SHA-256 fingerprint of the keystore's ML-DSA public key — a safe
      // identifier that reveals nothing usable (the key itself is 2 592 bytes
      // of public data). Compared against the ON-CHAIN registered key's
      // fingerprint to prove the local key is the one the chain verifies.
      const fingerprint = p.pqcPublicKey
        ? createHash("sha256")
            .update(Buffer.from(p.pqcPublicKey.slice(2), "hex"))
            .digest("hex")
            .slice(0, 16)
        : null;
      const keyMatch =
        fingerprint != null && pqc?.onChainKeyFingerprint != null
          ? fingerprint === pqc.onChainKeyFingerprint
          : null;

      const involved = agreements.filter((a) =>
        a.participants.some((x) => x.address.toLowerCase() === addressLower),
      );

      const agreementRoles: ParticipantAgreementRole[] = await Promise.all(
        involved.map(async (a) => {
          const idx = a.participants.findIndex(
            (x) => x.address.toLowerCase() === addressLower,
          );
          const key = BigInt(a.key);
          const [approved, confirmed] = await Promise.all([
            hasApproved(key, p.evmAddress as Address, a.currentVersion),
            hasConfirmed(key, p.evmAddress as Address, a.currentVersion),
          ]);
          return {
            key: a.key,
            reference: a.reference ?? a.agreementId,
            title: a.title,
            state: a.state,
            version: a.currentVersion,
            role: a.participants[idx]?.role ?? `Party ${idx + 1}`,
            approved,
            confirmed,
          };
        }),
      );

      return {
        address: p.evmAddress,
        keystoreRole: p.role,
        canSign: Boolean(p.privateKey && p.pqcSecretKey),
        pqc: pqc
          ? {
              registered: pqc.registered,
              possessionProven: pqc.possessionProven,
              algorithm: pqc.algorithm,
            }
          : null,
        pqcKeyFingerprint: fingerprint,
        keyMatch,
        agreements: agreementRoles,
        agreementCount: agreementRoles.length,
      };
    }),
  );
}
