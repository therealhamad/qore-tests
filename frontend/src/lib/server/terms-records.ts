/**
 * Application-side terms records.
 *
 * The CoordinationRegistry stores ONLY SHAKE-256 commitments on-chain — never
 * terms. Commercial terms therefore live in an application record, keyed by
 * commitment hash. Every record is verified against the on-chain
 * `versionCommitment` before it is displayed; a record that does not verify is
 * shown as "unverified" or not at all.
 *
 * The records below correspond to the executed POC scenario (QC-POC-001) in
 * qore-tests/scripts/run-agreement-demo.ts — the same canonical terms whose
 * commitments are stored on-chain for agreement key 1.
 */
import type { AgreementTerms } from "./terms";

export interface TermsRecord extends AgreementTerms {
  /** Stable human title for the agreement (application-side). */
  title: string;
  /** External business reference (application-side). */
  reference: string;
  /** Display names per participant address (application-side). */
  displayNames: Record<string, string>;
}

export const DEMO_TERMS_RECORDS: TermsRecord[] = [
  {
    agreementId: "QC-POC-001",
    version: 1,
    buyer: "0xf69bA366e2fF32497662b987983D31239DC07203",
    supplier: "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D",
    logistics: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
    product: "Component A",
    quantity: 100,
    unitPrice: "50000000",
    currency: "USDC",
    deliveryDeadline: "2026-12-15",
    conditions: "Buyer must confirm receipt.",
    title: "Component A supply agreement",
    reference: "QC-POC-001",
    displayNames: {
      "0xf69bA366e2fF32497662b987983D31239DC07203": "Meridian Fabrication Ltd.",
      "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D": "Halden Precision Works",
      "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D": "Corrida Freight Partners",
    },
  },
  {
    agreementId: "QC-POC-001",
    version: 2,
    buyer: "0xf69bA366e2fF32497662b987983D31239DC07203",
    supplier: "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D",
    logistics: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
    product: "Component A",
    quantity: 92,
    unitPrice: "50000000",
    currency: "USDC",
    deliveryDeadline: "2026-12-15",
    conditions: "Buyer must confirm receipt.",
    title: "Component A supply agreement",
    reference: "QC-POC-001",
    displayNames: {
      "0xf69bA366e2fF32497662b987983D31239DC07203": "Meridian Fabrication Ltd.",
      "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D": "Halden Precision Works",
      "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D": "Corrida Freight Partners",
    },
  },
];

export function findTermsByCommitment(
  commitment: string,
): TermsRecord | null {
  return (
    DEMO_TERMS_RECORDS.find(
      (t) => commitment.toLowerCase() === commitmentOf(t),
    ) ?? null
  );
}

import { agreementCommitmentHex } from "./terms";
function commitmentOf(t: AgreementTerms): string {
  return agreementCommitmentHex(t);
}
