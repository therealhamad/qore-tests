/**
 * Commitment tests — the application's canonicalization + SHAKE-256 pipeline
 * must reproduce the commitments actually stored on-chain for the known-good
 * demo agreement (key 1). These hashes are chain facts observed from the
 * deployed registry; if this test fails, the terms pipeline has drifted from
 * the protocol.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { agreementCommitmentHex, type AgreementTerms } from "../src/lib/server/terms";

const ADDRESSES = {
  buyer: "0xf69bA366e2fF32497662b987983D31239DC07203",
  supplier: "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D",
  logistics: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
} as const;

function termsV1(): AgreementTerms {
  return {
    agreementId: "QC-POC-001",
    version: 1,
    buyer: ADDRESSES.buyer,
    supplier: ADDRESSES.supplier,
    logistics: ADDRESSES.logistics,
    product: "Component A",
    quantity: 100,
    unitPrice: "50000000",
    currency: "USDC",
    deliveryDeadline: "2026-12-15",
    conditions: "Buyer must confirm receipt.",
  };
}

/** Observed on-chain via versionCommitment(1, 1). */
const ON_CHAIN_V1 = "0x68eef6cc2c88a750b2f1d07ec8b3a0c116c0fa37a455fbe8c07451dbe4386a47";
/** Observed on-chain via versionCommitment(1, 2). */
const ON_CHAIN_V2 = "0xc4e685a62ae42fb7cea894f1deffca49453076131c33652aa4d6369fae3ad4c4";

test("v1 terms commitment matches the on-chain commitment", () => {
  assert.equal(agreementCommitmentHex(termsV1()), ON_CHAIN_V1);
});

test("v2 terms commitment matches the on-chain commitment", () => {
  const v2 = { ...termsV1(), version: 2, quantity: 92 };
  assert.equal(agreementCommitmentHex(v2), ON_CHAIN_V2);
});

test("commitment is deterministic across invocations", () => {
  assert.equal(agreementCommitmentHex(termsV1()), agreementCommitmentHex(termsV1()));
});

test("any term change produces a different commitment", () => {
  const changed = { ...termsV1(), quantity: 99 };
  assert.notEqual(agreementCommitmentHex(changed), ON_CHAIN_V1);
});

test("version change alone produces a different commitment", () => {
  const changed = { ...termsV1(), version: 2 };
  assert.notEqual(agreementCommitmentHex(changed), ON_CHAIN_V1);
  assert.notEqual(agreementCommitmentHex(changed), ON_CHAIN_V2);
});
