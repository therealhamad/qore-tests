/**
 * Creation-input validation tests — mirror the ACTUAL contract constraints
 * (three distinct non-zero participants, creator among them) and the canonical
 * terms field rules.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCreateInput, type CreateAgreementInput } from "../src/lib/server/actions";

const A = "0xf69bA366e2fF32497662b987983D31239DC07203";
const B = "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D";
const C = "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D";

function validInput(): CreateAgreementInput {
  return {
    actor: A,
    title: "Test supply agreement",
    reference: "QC-TEST-001",
    category: "Procurement",
    description: "Test",
    participants: [
      { address: A, role: "Buyer" },
      { address: B, role: "Supplier" },
      { address: C, role: "Logistics provider" },
    ],
    terms: {
      product: "Component A",
      quantity: 100,
      unitPrice: "50",
      currency: "USDC",
      deliveryDeadline: "2026-12-15",
      conditions: "Buyer must confirm receipt.",
    },
  };
}

test("valid creation input passes and canonicalizes", () => {
  const r = validateCreateInput(validInput());
  assert.equal(r.ok, true);
  assert.ok(r.canonicalTerms);
  assert.equal(r.canonicalTerms!.quantity, 100);
  // "50" → 50_000_000 micro units
  assert.equal(r.canonicalTerms!.unitPrice, "50000000");
  assert.deepEqual(r.roleLabels, ["Buyer", "Supplier", "Logistics provider"]);
});

test("duplicate participants are rejected (contract rule)", () => {
  const input = validInput();
  input.participants[2] = { address: B, role: "Inspector" };
  const r = validateCreateInput(input);
  assert.equal(r.ok, false);
  assert.match(r.error!, /distinct/i);
});

test("fewer or more than three participants is rejected (contract rule)", () => {
  const two = validInput();
  two.participants = two.participants.slice(0, 2);
  assert.equal(validateCreateInput(two).ok, false);

  const four = validInput();
  four.participants.push({ address: "0x0000000000000000000000000000000000000001", role: "Auditor" });
  assert.equal(validateCreateInput(four).ok, false);
});

test("creator must be among the participants (contract rule)", () => {
  const input = validInput();
  input.actor = "0x0000000000000000000000000000000000000009";
  const r = validateCreateInput(input);
  assert.equal(r.ok, false);
  assert.match(r.error!, /creating participant/i);
});

test("zero address participant is rejected", () => {
  const input = validInput();
  input.participants[1] = { address: "0x0000000000000000000000000000000000000000", role: "Supplier" };
  assert.equal(validateCreateInput(input).ok, false);
});

test("malformed address is rejected", () => {
  const input = validInput();
  input.participants[1] = { address: "0x123", role: "Supplier" };
  assert.equal(validateCreateInput(input).ok, false);
});

test("invalid terms are rejected", () => {
  const zeroQty = validInput();
  zeroQty.terms.quantity = 0;
  assert.equal(validateCreateInput(zeroQty).ok, false);

  const fractionalQty = validInput();
  fractionalQty.terms.quantity = 10.5;
  assert.equal(validateCreateInput(fractionalQty).ok, false);

  const badPrice = validInput();
  badPrice.terms.unitPrice = "-5";
  assert.equal(validateCreateInput(badPrice).ok, false);

  const badCurrency = validInput();
  badCurrency.terms.currency = "USDC1";
  assert.equal(validateCreateInput(badCurrency).ok, false);

  const badDeadline = validInput();
  badDeadline.terms.deliveryDeadline = "15/12/2026";
  assert.equal(validateCreateInput(badDeadline).ok, false);

  const emptyProduct = validInput();
  emptyProduct.terms.product = "  ";
  assert.equal(validateCreateInput(emptyProduct).ok, false);
});

test("invalid references are rejected", () => {
  const short = validInput();
  short.reference = "AB";
  assert.equal(validateCreateInput(short).ok, false);

  const badChars = validInput();
  badChars.reference = "QC TEST/001";
  assert.equal(validateCreateInput(badChars).ok, false);
});

test("missing role labels are rejected", () => {
  const input = validInput();
  input.participants[1].role = "";
  assert.equal(validateCreateInput(input).ok, false);
});
