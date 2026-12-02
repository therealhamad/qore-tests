/**
 * Application-side store tests (terms records, dispute records, tx refs).
 * Runs against an isolated data directory so the real store is untouched.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StoredTerms } from "../src/lib/server/store";

before(() => {
  process.env.APP_DATA_DIR = mkdtempSync(join(tmpdir(), "qore-store-test-"));
});

const KEY = "42";

test("terms round-trip: upsert, update, order by version", async () => {
  const { upsertTerms, loadTerms } = await import("../src/lib/server/store");
  const base = {
    agreementId: "QC-TEST",
    version: 1,
    buyer: "0xf69bA366e2fF32497662b987983D31239DC07203",
    supplier: "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D",
    logistics: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
    product: "Widget",
    quantity: 10,
    unitPrice: "1000000",
    currency: "USDC",
    deliveryDeadline: "2027-01-01",
    conditions: "",
    roleLabels: ["Buyer", "Supplier", "Logistics"] as [string, string, string],
    meta: {
      title: "Test",
      reference: "QC-TEST",
      category: "Procurement",
      description: "",
      displayNames: {},
      createdBy: "0xf69bA366e2fF32497662b987983D31239DC07203",
      createdAt: new Date().toISOString(),
    },
  } as unknown as StoredTerms;

  await upsertTerms(KEY, base);
  await upsertTerms(KEY, { ...base, version: 2, quantity: 8 });
  // Update version 1 in place
  await upsertTerms(KEY, { ...base, quantity: 12 });

  const all = await loadTerms(KEY);
  assert.deepEqual(
    all.map((t) => [t.version, t.quantity]),
    [
      [1, 12],
      [2, 8],
    ],
  );
});

test("dispute records round-trip per nonce", async () => {
  const { upsertDispute, loadDisputes } = await import("../src/lib/server/store");
  await upsertDispute({
    agreementKey: KEY,
    disputeNonce: 1,
    category: "Delivery shortfall",
    reason: "delivery-confirmed-92-of-100",
    evidenceNote: "GRN-2214",
    initiator: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
    openedTxHash: "0xabc",
    openedAt: new Date().toISOString(),
  });
  // Same nonce → update, not duplicate
  await upsertDispute({
    agreementKey: KEY,
    disputeNonce: 1,
    category: "Delivery shortfall",
    reason: "delivery-confirmed-92-of-100",
    evidenceNote: "GRN-2214-revised",
    initiator: "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D",
    openedTxHash: "0xabc",
    openedAt: new Date().toISOString(),
  });
  const all = await loadDisputes(KEY);
  assert.equal(all.length, 1);
  assert.equal(all[0].evidenceNote, "GRN-2214-revised");
});

test("tx refs dedupe by hash and preserve order", async () => {
  const { appendTxRef, loadTxRefs } = await import("../src/lib/server/store");
  await appendTxRef(KEY, {
    txHash: "0xaaa",
    label: "Agreement created",
    kind: "create",
    actor: "0xf69bA366e2fF32497662b987983D31239DC07203",
    blockNumber: "100",
    recordedAt: new Date().toISOString(),
  });
  await appendTxRef(KEY, {
    txHash: "0xAAA", // same hash, different case → dedupe
    label: "Agreement created",
    kind: "create",
    actor: null,
    blockNumber: "100",
    recordedAt: new Date().toISOString(),
  });
  await appendTxRef(KEY, {
    txHash: "0xbbb",
    label: "Version 1 approved",
    kind: "approve",
    actor: "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D",
    blockNumber: "101",
    recordedAt: new Date().toISOString(),
  });
  const all = await loadTxRefs(KEY);
  assert.equal(all.length, 2);
  assert.equal(all[0].txHash, "0xaaa");
  assert.equal(all[1].txHash, "0xbbb");
});

test("terms seed for agreement 1 verifies against on-chain commitments", async () => {
  const { termsForAgreement } = await import("../src/lib/server/terms-records");
  const { agreementCommitmentHex } = await import("../src/lib/server/terms");
  const records = await termsForAgreement("1");
  assert.equal(records.length, 2);
  assert.equal(
    agreementCommitmentHex(records[0]),
    "0x68eef6cc2c88a750b2f1d07ec8b3a0c116c0fa37a455fbe8c07451dbe4386a47",
  );
  assert.equal(
    agreementCommitmentHex(records[1]),
    "0xc4e685a62ae42fb7cea894f1deffca49453076131c33652aa4d6369fae3ad4c4",
  );
});
