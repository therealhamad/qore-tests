/**
 * Terms records: application-side commercial terms keyed by agreement.
 *
 * The CoordinationRegistry stores ONLY SHAKE-256 commitments — never terms.
 * Terms therefore live in the application store (data/terms-<key>.json) and
 * are re-verified against the on-chain `versionCommitment` on every read
 * before they are displayed. A record that does not verify is never shown
 * as fact.
 *
 * The seed below describes the executed POC scenario (QC-POC-001, agreement
 * key 1) — the canonical terms whose commitments are stored on-chain. Its
 * canonical fields are byte-identical to the ones used at creation time in
 * backend/scripts/run-agreement-demo.ts.
 */
import type { StoredTerms } from "./store";
import { loadTerms, saveTerms } from "./store";
import { agreementCommitmentHex, type AgreementTerms } from "./terms";

const ADDRESSES = {
  buyer: "0xf69bA366e2fF32497662b987983D31239DC07203",
  supplier: "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D",
  logistics: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
} as const;

const DISPLAY_NAMES: Record<string, string> = {
  [ADDRESSES.buyer]: "Meridian Fabrication Ltd.",
  [ADDRESSES.supplier]: "Halden Precision Works",
  [ADDRESSES.logistics]: "Corrida Freight Partners",
};

function seedRecord(version: number, quantity: number): StoredTerms {
  return {
    agreementId: "QC-POC-001",
    version,
    buyer: ADDRESSES.buyer,
    supplier: ADDRESSES.supplier,
    logistics: ADDRESSES.logistics,
    product: "Component A",
    quantity,
    unitPrice: "50000000",
    currency: "USDC",
    deliveryDeadline: "2026-12-15",
    conditions: "Buyer must confirm receipt.",
    roleLabels: ["Buyer", "Supplier", "Logistics provider"],
    meta: {
      title: "Component A supply agreement",
      reference: "QC-POC-001",
      category: "Procurement",
      description:
        "Supply of Component A units under the POC end-to-end scenario, including the delivery shortfall dispute and renegotiated amendment.",
      displayNames: DISPLAY_NAMES,
      createdBy: ADDRESSES.buyer,
      createdAt: "2026-11-24T07:13:41.000Z",
    },
  };
}

const SEED_AGREEMENT_1: StoredTerms[] = [seedRecord(1, 100), seedRecord(2, 92)];

/** Load terms for an agreement, seeding the known POC scenario on first use. */
export async function termsForAgreement(key: string): Promise<StoredTerms[]> {
  let records = await loadTerms(key);
  if (records.length === 0 && key === "1") {
    records = SEED_AGREEMENT_1;
    await saveTerms(key, records);
  }
  return records;
}

export interface TermsLookup {
  agreementKey: string;
  record: StoredTerms;
}

/** Find a stored terms record by its commitment, across known agreements. */
export async function findTermsByCommitment(
  commitment: string,
): Promise<TermsLookup | null> {
  // Known agreement keys: seed + every agreement with stored records.
  const keys = new Set<string>(["1"]);
  const index = await loadTermsIndex();
  for (const k of index) keys.add(k);
  for (const key of keys) {
    for (const record of await termsForAgreement(key)) {
      if (agreementCommitmentHex(record).toLowerCase() === commitment.toLowerCase()) {
        return { agreementKey: key, record };
      }
    }
  }
  return null;
}

import { readFile } from "node:fs/promises";
import path from "node:path";

const DATA_DIR = path.resolve(process.cwd(), "data");

/** Cheap index of agreement keys that have stored terms. */
async function loadTermsIndex(): Promise<string[]> {
  try {
    const files = await readFile(path.join(DATA_DIR, "index.json"), "utf8");
    return JSON.parse(files) as string[];
  } catch {
    return [];
  }
}

export async function registerTermsIndex(agreementKey: string): Promise<void> {
  const keys = new Set(await loadTermsIndex());
  keys.add(agreementKey);
  await saveTermsIndex([...keys]);
}

async function saveTermsIndex(keys: string[]): Promise<void> {
  const { mkdir, writeFile } = await import("node:fs/promises");
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(
    path.join(DATA_DIR, "index.json"),
    JSON.stringify([...keys].sort(), null, 2) + "\n",
    "utf8",
  );
}

/** The canonical terms subset of a stored record (for canonicalize()). */
export function canonicalTermsOf(record: StoredTerms): AgreementTerms {
  return {
    agreementId: record.agreementId,
    version: record.version,
    buyer: record.buyer,
    supplier: record.supplier,
    logistics: record.logistics,
    product: record.product,
    quantity: record.quantity,
    unitPrice: record.unitPrice,
    currency: record.currency,
    deliveryDeadline: record.deliveryDeadline,
    conditions: record.conditions,
  };
}
