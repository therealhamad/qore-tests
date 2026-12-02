/**
 * Application-side metadata store.
 *
 * The CoordinationRegistry stores ONLY commitments and lifecycle state
 * on-chain. Everything else the workspace shows — human titles, references,
 * role labels, display names, dispute categories/evidence notes, transaction
 * references for newly executed actions — is application-side metadata stored
 * here as simple JSON files under frontend/data/.
 *
 * This is NOT a second source of truth for agreement state: every state field
 * the UI renders comes from contract reads. Terms records are keyed by their
 * SHAKE-256 commitment and are re-verified against the chain on every read
 * (see agreement.ts); a record whose commitment does not match is never
 * displayed as fact.
 */
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";

const DATA_DIR = process.env.APP_DATA_DIR ?? path.resolve(process.cwd(), "data");

async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path.join(DATA_DIR, file), "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(file: string, value: unknown): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const target = path.join(DATA_DIR, file);
  const tmp = `${target}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  await rename(tmp, target);
}

// ---------------------------------------------------------------------------
// Terms records — one file per agreement key.
// ---------------------------------------------------------------------------

export interface StoredParticipant {
  address: string;
  /** Application-side role label (the canonical commitment slots stay fixed). */
  role: string;
  displayName: string | null;
}

export interface StoredTerms {
  /** Canonical, committed fields (serialized by canonicalize()). */
  agreementId: string;
  version: number;
  /** Canonical slot addresses — slot 0/1/2 of the contract's address[3]. */
  buyer: string;
  supplier: string;
  logistics: string;
  product: string;
  quantity: number;
  unitPrice: string;
  currency: string;
  deliveryDeadline: string;
  conditions: string;
  /** Application-side labels for the three canonical slots. */
  roleLabels: [string, string, string];
  /** Application-side metadata — never part of the commitment. */
  meta: {
    title: string;
    reference: string;
    category: string;
    description: string;
    displayNames: Record<string, string>;
    createdBy: string;
    createdAt: string;
  };
}

export async function loadTerms(agreementKey: string): Promise<StoredTerms[]> {
  return (await readJson<StoredTerms[]>(`terms-${agreementKey}.json`)) ?? [];
}

export async function saveTerms(
  agreementKey: string,
  terms: StoredTerms[],
): Promise<void> {
  await writeJson(`terms-${agreementKey}.json`, terms);
}

export async function upsertTerms(
  agreementKey: string,
  record: StoredTerms,
): Promise<void> {
  const all = await loadTerms(agreementKey);
  const idx = all.findIndex((t) => t.version === record.version);
  if (idx >= 0) all[idx] = record;
  else all.push(record);
  all.sort((a, b) => a.version - b.version);
  await saveTerms(agreementKey, all);
}

// ---------------------------------------------------------------------------
// Event-source hints — cached negative results for the log scan.
//
// The Diana node prunes old block history. Once we determine that an
// agreement's events are NOT retrievable as on-chain logs, we remember that
// (data/events-source-<key>.json) so subsequent loads skip the expensive scan
// and go straight to the indexed records. Current state is always read live
// regardless; only the historical log scan is skipped.
// ---------------------------------------------------------------------------

export type EventSourceHint = "on-chain-log" | "application-record" | "indexed-run-record";

export async function loadEventSourceHint(agreementKey: string): Promise<EventSourceHint | null> {
  return (await readJson<EventSourceHint>(`events-source-${agreementKey}.json`)) ?? null;
}

export async function saveEventSourceHint(agreementKey: string, hint: EventSourceHint): Promise<void> {
  await writeJson(`events-source-${agreementKey}.json`, hint);
}

// ---------------------------------------------------------------------------
// Dispute records — keyed by agreement key; one entry per dispute nonce.
// ---------------------------------------------------------------------------

export interface StoredDispute {
  agreementKey: string;
  disputeNonce: number;
  /** Application-side category chosen in the UI. */
  category: string;
  /** The reason tag submitted on-chain (public on-chain data). */
  reason: string;
  /** Application-side evidence note / reference — NOT on-chain. */
  evidenceNote: string | null;
  initiator: string;
  openedTxHash: string | null;
  openedAt: string;
}

export async function loadDisputes(agreementKey: string): Promise<StoredDispute[]> {
  return (await readJson<StoredDispute[]>(`disputes-${agreementKey}.json`)) ?? [];
}

export async function saveDisputes(
  agreementKey: string,
  disputes: StoredDispute[],
): Promise<void> {
  await writeJson(`disputes-${agreementKey}.json`, disputes);
}

export async function upsertDispute(record: StoredDispute): Promise<void> {
  const all = await loadDisputes(record.agreementKey);
  const idx = all.findIndex((d) => d.disputeNonce === record.disputeNonce);
  if (idx >= 0) all[idx] = record;
  else all.push(record);
  await saveDisputes(record.agreementKey, all);
}

// ---------------------------------------------------------------------------
// Transaction reference log — one file per agreement key.
// ---------------------------------------------------------------------------

export interface StoredTxRef {
  txHash: string;
  label: string;
  actor: string | null;
  kind: string;
  blockNumber: string | null;
  recordedAt: string;
}

export async function loadTxRefs(agreementKey: string): Promise<StoredTxRef[]> {
  return (await readJson<StoredTxRef[]>(`txrefs-${agreementKey}.json`)) ?? [];
}

export async function appendTxRef(
  agreementKey: string,
  ref: StoredTxRef,
): Promise<void> {
  const all = await loadTxRefs(agreementKey);
  if (!all.some((t) => t.txHash.toLowerCase() === ref.txHash.toLowerCase())) {
    all.push(ref);
    await writeJson(`txrefs-${agreementKey}.json`, all);
  }
}
