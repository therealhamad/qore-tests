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
import { cached } from "./cache";
import type { ParticipantDirectoryEntry, ParticipantAgreementRole } from "../types";

export type { ParticipantDirectoryEntry, ParticipantAgreementRole };

export async function getParticipantsDirectory(): Promise<
  ParticipantDirectoryEntry[]
> {
  return cached("participants", 30_000, buildParticipantsDirectory);
}

async function buildParticipantsDirectory(): Promise<
  ParticipantDirectoryEntry[]
> {
  const keystore = await loadParticipants();
  const agreements = await getAgreementSummaries(null);

  // Every independent read in one concurrent wave — the RPC batches them.
  const pqcStatuses = await Promise.all(
    keystore.map((p) => pqcKeyStatus(p.evmAddress as Address)),
  );
  // approvalMap: "<address>:<agreementKey>" -> { approved, confirmed }
  type ApprovalCell = readonly [string, { approved: boolean | null; confirmed: boolean | null }];
  const approvalCells = await Promise.all(
    keystore.flatMap((p) =>
      agreements
        .filter((a) =>
          a.participants.some((x) => x.address.toLowerCase() === p.evmAddress.toLowerCase()),
        )
        .flatMap((a): Promise<ApprovalCell>[] => {
          const k = `${p.evmAddress.toLowerCase()}:${a.key}`;
          return [
            hasApproved(BigInt(a.key), p.evmAddress as Address, a.currentVersion).then(
              (approved): ApprovalCell => [k, { approved, confirmed: null }],
            ),
            hasConfirmed(BigInt(a.key), p.evmAddress as Address, a.currentVersion).then(
              (confirmed): ApprovalCell => [k, { approved: null, confirmed }],
            ),
          ];
        }),
    ),
  );
  const approvalMap = new Map<string, { approved: boolean | null; confirmed: boolean | null }>();
  for (const [k, v] of approvalCells) {
    const prev = approvalMap.get(k) ?? { approved: null, confirmed: null };
    approvalMap.set(k, { ...prev, ...v });
  }

  return keystore.map((p, pIdx) => {
    const addressLower = p.evmAddress.toLowerCase();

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
      const pqc = pqcStatuses[pIdx];
      const keyMatch =
        fingerprint != null && pqc?.onChainKeyFingerprint != null
          ? fingerprint === pqc.onChainKeyFingerprint
          : null;

      const involved = agreements.filter((a) =>
        a.participants.some((x) => x.address.toLowerCase() === addressLower),
      );

      const agreementRoles: ParticipantAgreementRole[] = involved.map((a) => {
        const idx = a.participants.findIndex(
          (x) => x.address.toLowerCase() === addressLower,
        );
        const status = approvalMap.get(`${addressLower}:${a.key}`) ?? {
          approved: null,
          confirmed: null,
        };
        return {
          key: a.key,
          reference: a.reference ?? a.agreementId,
          title: a.title,
          state: a.state,
          version: a.currentVersion,
          role: a.participants[idx]?.role ?? `Party ${idx + 1}`,
          approved: status.approved ?? false,
          confirmed: status.confirmed ?? false,
        };
      });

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
  });
}
