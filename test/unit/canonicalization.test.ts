/**
 * Unit tests: canonicalization + SHAKE-256 commitments (Phase I).
 * Pure TypeScript, no network. Run: npm run test:unit
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalize, canonicalHex, type AgreementTerms } from "../../src/agreements/canonicalize.js";
import { agreementCommitment, commitmentHex, approvalMessage, APPROVAL_DOMAIN } from "../../src/agreements/commitments.js";
import { shake256 } from "@qorechain/pqc";
import { shake256 as shake256Noble } from "@noble/hashes/sha3";
import { bytesToHex } from "@noble/hashes/utils";
import { keccak256, stringToHex } from "viem";

const REGISTRY = "0x1111111111111111111111111111111111111111";
const CHAIN = "qorechain-diana";
const EVM_CHAIN = 9800;

function terms(overrides: Partial<AgreementTerms> = {}): AgreementTerms {
  return {
    agreementId: "QC-POC-001",
    version: 1,
    buyer: "0x648FA38106E5C708103700DbDa49B56ac3b75c9F",
    supplier: "0x5d0ec49ebFe1d76809EC1E617351e32C59fC21f1",
    logistics: "0x4f552d28f52d0B8E24bED2A67bc7d5725642d9B2",
    product: "Component A",
    quantity: 100,
    unitPrice: "50000000", // 50 USDC in micro-units (6 decimals)
    currency: "USDC",
    deliveryDeadline: "2026-12-15",
    conditions: "Buyer must confirm receipt.",
    ...overrides,
  };
}

test("SHAKE-256 is not keccak256 (different digest for same input)", () => {
  const input = new TextEncoder().encode("qorechain-coordination-poc");
  const shake = Buffer.from(shake256(input, 32)).toString("hex");
  const keccak = keccak256(stringToHex(new TextDecoder().decode(input))).slice(2);
  assert.notEqual(shake, keccak);
});

test("SHAKE-256 matches an independent implementation (@noble/hashes)", () => {
  // Cross-check the official @qorechain/pqc binding against @noble/hashes
  // (itself validated against NIST FIPS 202 vectors). Two independent
  // implementations must agree byte-for-byte.
  const inputs = [
    new Uint8Array(0),
    new TextEncoder().encode("qorechain-coordination-poc"),
    new Uint8Array(1000).fill(0xab),
  ];
  for (const input of inputs) {
    for (const outLen of [32, 64, 100]) {
      const official = Buffer.from(shake256(input, outLen)).toString("hex");
      const noble = bytesToHex(shake256Noble(input, { dkLen: outLen }));
      assert.equal(official, noble, `shake256(len=${input.length}, out=${outLen})`);
    }
  }
});

test("canonicalization is deterministic", () => {
  assert.equal(canonicalHex(terms()), canonicalHex(terms()));
});

test("JSON property order does not change the commitment", () => {
  const t = terms();
  // Same data, different insertion order — JSON.stringify order differs but
  // canonicalize() reads fixed fields, so the commitment must be identical.
  const reordered = JSON.parse(JSON.stringify(t, Object.keys(t).reverse())) as AgreementTerms;
  assert.equal(commitmentHex(reordered), commitmentHex(t));
});

test("every changed field changes the commitment", () => {
  const base = commitmentHex(terms());
  const variants: Partial<AgreementTerms>[] = [
    { agreementId: "QC-POC-002" },
    { version: 2 },
    { product: "Component B" },
    { quantity: 92 },
    { unitPrice: "46000000" },
    { currency: "EUR" },
    { deliveryDeadline: "2026-12-16" },
    { conditions: "changed" },
  ];
  for (const v of variants) {
    assert.notEqual(commitmentHex(terms(v)), base, `variant ${JSON.stringify(v)} must change commitment`);
  }
});

test("changed version changes the commitment (approval invalidation basis)", () => {
  assert.notEqual(commitmentHex(terms({ version: 1 })), commitmentHex(terms({ version: 2 })));
});

test("commitment is exactly 32 bytes", () => {
  assert.equal(agreementCommitment(terms()).length, 32);
});

test("approval message framing: QoreSign domain || chainId || payload(domain || evmChainId(u256be) || registry(20) || participant(20) || agreementKey(32) || version(4) || commitment(32))", () => {
  const c = agreementCommitment(terms());
  const msg = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, terms().buyer, 7n, 3, c);
  const qoreSignPrefix = new TextEncoder().encode("qorechain-msg-v1|" + CHAIN + "|");
  const payloadPrefix = new TextEncoder().encode(APPROVAL_DOMAIN);
  const u = Buffer.from(msg);
  assert.ok(u.subarray(0, qoreSignPrefix.length).equals(Buffer.from(qoreSignPrefix)));
  assert.ok(
    u.subarray(qoreSignPrefix.length, qoreSignPrefix.length + payloadPrefix.length)
      .equals(Buffer.from(payloadPrefix)),
  );
  let off = qoreSignPrefix.length + payloadPrefix.length;
  // evmChainId as u256be
  const chainWord = Buffer.alloc(32);
  chainWord.writeUInt32BE(EVM_CHAIN, 28);
  assert.ok(u.subarray(off, off + 32).equals(chainWord));
  off += 32;
  const registryBytes = u.subarray(off, off + 20);
  assert.equal("0x" + registryBytes.toString("hex"), REGISTRY.toLowerCase());
  off += 20;
  const participantBytes = u.subarray(off, off + 20);
  assert.equal("0x" + participantBytes.toString("hex"), terms().buyer.toLowerCase());
  off += 20;
  // agreementKey u256be = 7
  const keyWord = Buffer.alloc(32);
  keyWord[31] = 7;
  assert.ok(u.subarray(off, off + 32).equals(keyWord));
  off += 32;
  // version u32be = 3
  const verWord = Buffer.from([0, 0, 0, 3]);
  assert.ok(u.subarray(off, off + 4).equals(verWord));
  off += 4;
  assert.equal(u.length - off, 32);
  assert.ok(u.subarray(off).equals(Buffer.from(c)));
});

test("canonical encoding round-trips field values unambiguously", () => {
  // Length-prefixed fields must not collide across different value splits.
  const a = terms({ product: "Component A", conditions: "x" });
  const b = terms({ product: "Component Ax", conditions: "" });
  assert.notEqual(canonicalHex(a), canonicalHex(b));
});
