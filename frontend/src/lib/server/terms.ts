/**
 * Canonical agreement terms serialization — a faithful port of
 * qore-tests/src/agreements/canonicalize.ts so the web app can verify that an
 * application-side terms record matches the commitment stored on-chain.
 *
 * Encoding (v1): "QCP1" || u8(tag) || u32be(len) || bytes, fixed field order.
 */
import { shake256 } from "@qorechain/pqc";

export const CANONICAL_MAGIC = "QCP1";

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
  agreementId: string;
  version: number;
  buyer: string;
  supplier: string;
  logistics: string;
  product: string;
  quantity: number;
  unitPrice: string;
  currency: string;
  deliveryDeadline: string;
  conditions: string;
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

function field(tag: number, value: Uint8Array): Uint8Array {
  const head = new Uint8Array(1 + 4);
  head[0] = tag;
  new DataView(head.buffer).setUint32(1, value.length, false);
  return concat([head, value]);
}

function text(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function addressBytes(addr: string): Uint8Array {
  const hex = addr.startsWith("0x") ? addr.slice(2) : addr;
  if (hex.length !== 40) throw new Error(`not a 20-byte address: ${addr}`);
  const b = new Uint8Array(20);
  for (let i = 0; i < 20; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return b;
}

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

/** SHAKE-256 commitment over the canonical terms — identical to the contract. */
export function agreementCommitmentHex(terms: AgreementTerms): `0x${string}` {
  return `0x${Buffer.from(shake256(canonicalize(terms), 32)).toString("hex")}`;
}
