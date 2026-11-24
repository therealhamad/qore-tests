/**
 * Deterministic canonical serialization of agreement terms.
 *
 * The same agreement must always produce the same commitment regardless of JSON
 * property order, whitespace or producer (frontend/backend). We therefore do
 * NOT hash JSON: we build a fixed-order, fixed-encoding byte string.
 *
 * Encoding (v1):
 *   field-tagged, length-prefixed UTF-8 / fixed-width integers, in a fixed
 *   field order. Every field is present (empty string for absent optional
 *   values), so no separator ambiguity exists.
 *
 *   "QCP1" || u8(fieldTag) || u32be(len) || bytes  … for each field in order
 *
 * Addresses are the 20-byte binary forms (0x… hex decoded); everything else is
 * UTF-8 text. Numbers are serialized as decimal strings with fixed semantics
 * (quantity: integer; unitPriceMicros: integer of the smallest currency unit).
 */
import { hexToBytes } from "../qorechain/accounts.js";

export const CANONICAL_MAGIC = "QCP1";

/** Field tags — fixed order, never reused, never reordered within a version. */
export const FIELD_TAGS = {
  agreementId: 1,
  version: 2,
  buyer: 3,
  supplier: 4,
  logistics: 5,
  product: 6,
  quantity: 7,
  unitPrice: 8,
  currency: 9,
  deliveryDeadline: 10,
  conditions: 11,
} as const;

export interface AgreementTerms {
  /** Stable human identifier, e.g. "QC-POC-001". */
  agreementId: string;
  /** Monotonic version, starts at 1. A change in terms ⇒ new version. */
  version: number;
  /** EVM (0x…) addresses of the three participants. */
  buyer: string;
  supplier: string;
  logistics: string;
  /** Product identifier or free-text description. */
  product: string;
  /** Integer quantity of units. */
  quantity: number;
  /** Unit price in the smallest unit of `currency` (e.g. USDC micro-units). */
  unitPrice: string;
  /** ISO 4217-ish currency code, e.g. "USDC". */
  currency: string;
  /** Delivery deadline, ISO-8601 date (UTC). */
  deliveryDeadline: string;
  /** Free-text conditions (kept short; never confidential data on-chain). */
  conditions: string;
}

function field(tag: number, value: Uint8Array): Uint8Array {
  const head = new Uint8Array(1 + 4);
  head[0] = tag;
  new DataView(head.buffer).setUint32(1, value.length, false); // big-endian
  return concat([head, value]);
}

function text(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function addressBytes(addr: string): Uint8Array {
  const hex = addr.startsWith("0x") ? addr.slice(2) : addr;
  if (hex.length !== 40) throw new Error(`not a 20-byte address: ${addr}`);
  return hexToBytes(addr);
}

/** The canonical byte serialization of an agreement version. */
export function canonicalize(terms: AgreementTerms): Uint8Array {
  const t = terms;
  return concat([
    text(CANONICAL_MAGIC),
    field(FIELD_TAGS.agreementId, text(t.agreementId)),
    field(FIELD_TAGS.version, text(String(t.version))),
    field(FIELD_TAGS.buyer, addressBytes(t.buyer)),
    field(FIELD_TAGS.supplier, addressBytes(t.supplier)),
    field(FIELD_TAGS.logistics, addressBytes(t.logistics)),
    field(FIELD_TAGS.product, text(t.product)),
    field(FIELD_TAGS.quantity, text(String(t.quantity))),
    field(FIELD_TAGS.unitPrice, text(t.unitPrice)),
    field(FIELD_TAGS.currency, text(t.currency)),
    field(FIELD_TAGS.deliveryDeadline, text(t.deliveryDeadline)),
    field(FIELD_TAGS.conditions, text(t.conditions)),
  ]);
}

/** Human-readable hex of the canonical bytes (for logs and test vectors). */
export function canonicalHex(terms: AgreementTerms): string {
  return "0x" + Buffer.from(canonicalize(terms)).toString("hex");
}
