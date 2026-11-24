/**
 * Unit tests: ML-DSA-87 signing/verification via the official @qorechain/sdk
 * bindings (Phase F local crypto). Pure TypeScript, no network.
 * Run: npm run test:unit
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generatePqcKeypair,
  pqcSign,
  pqcVerify,
  ML_DSA_87_PUBLIC_KEY_LENGTH,
  ML_DSA_87_SECRET_KEY_LENGTH,
  ML_DSA_87_SIGNATURE_LENGTH,
} from "@qorechain/sdk";
import { agreementCommitment, approvalMessage } from "../../src/agreements/commitments.js";
import type { AgreementTerms } from "../../src/agreements/canonicalize.js";

const REGISTRY = "0x1111111111111111111111111111111111111111";
const CHAIN = "qorechain-diana";
const EVM_CHAIN = 9800;
const AGREEMENT_KEY = 1n;
const VERSION = 1;
const BUYER = "0x648FA38106E5C708103700DbDa49B56ac3b75c9F";
const SUPPLIER = "0x5d0ec49ebFe1d76809EC1E617351e32C59fC21f1";

const terms: AgreementTerms = {
  agreementId: "QC-POC-001",
  version: 1,
  buyer: BUYER,
  supplier: SUPPLIER,
  logistics: "0x4f552d28f52d0B8E24bED2A67bc7d5725642d9B2",
  product: "Component A",
  quantity: 100,
  unitPrice: "50000000",
  currency: "USDC",
  deliveryDeadline: "2026-12-15",
  conditions: "Buyer must confirm receipt.",
};

function hex(b: Uint8Array): string {
  return "0x" + Buffer.from(b).toString("hex");
}
function unhex(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s.slice(2), "hex"));
}

test("ML-DSA-87 key sizes match the QoreChain spec", () => {
  const kp = generatePqcKeypair();
  assert.equal(kp.publicKey.length, ML_DSA_87_PUBLIC_KEY_LENGTH); // 2592
  assert.equal(kp.secretKey.length, ML_DSA_87_SECRET_KEY_LENGTH); // 4896
});

test("deterministic signing: same key + message ⇒ same signature (FIPS 204 §3.4, rnd=0)", () => {
  const kp = generatePqcKeypair(new Uint8Array(32).fill(7));
  const msg = new TextEncoder().encode("determinism probe");
  assert.equal(hex(pqcSign(kp.secretKey, msg)), hex(pqcSign(kp.secretKey, msg)));
});

test("seed-derived keypairs are reproducible", () => {
  const seed = new Uint8Array(32).fill(9);
  const a = generatePqcKeypair(seed);
  const b = generatePqcKeypair(seed);
  assert.equal(hex(a.publicKey), hex(b.publicKey));
  assert.equal(hex(a.secretKey), hex(b.secretKey));
});

test("valid agreement-commitment signature verifies locally", () => {
  const kp = generatePqcKeypair();
  const commitment = agreementCommitment(terms);
  const message = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, commitment);
  const sig = pqcSign(kp.secretKey, message);
  assert.equal(sig.length, ML_DSA_87_SIGNATURE_LENGTH);
  assert.equal(pqcVerify(kp.publicKey, message, sig), true);
});

test("negative: one flipped message byte fails verification", () => {
  const kp = generatePqcKeypair();
  const message = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, agreementCommitment(terms));
  const sig = pqcSign(kp.secretKey, message);
  const tampered = new Uint8Array(message);
  tampered[tampered.length - 1] ^= 0x01;
  assert.equal(pqcVerify(kp.publicKey, tampered, sig), false);
});

test("negative: another participant's public key fails verification", () => {
  const buyer = generatePqcKeypair();
  const supplier = generatePqcKeypair();
  const message = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, agreementCommitment(terms));
  const sig = pqcSign(buyer.secretKey, message);
  assert.equal(pqcVerify(supplier.publicKey, message, sig), false);
});

test("negative: corrupted signature fails verification", () => {
  const kp = generatePqcKeypair();
  const message = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, agreementCommitment(terms));
  const sig = new Uint8Array(pqcSign(kp.secretKey, message));
  sig[100] ^= 0xff;
  assert.equal(pqcVerify(kp.publicKey, message, sig), false);
});

test("negative: signature for a previous agreement version fails for the new version", () => {
  const kp = generatePqcKeypair();
  const v1 = agreementCommitment(terms);
  const v2 = agreementCommitment({ ...terms, version: 2, quantity: 92 });
  const sigV1 = pqcSign(kp.secretKey, approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, 1, v1));
  // The v2 message differs, so the v1 signature must not verify against it.
  assert.equal(
    pqcVerify(kp.publicKey, approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, 2, v2), sigV1),
    false,
  );
});

test("negative: signature made for another registry address fails (replay protection)", () => {
  const kp = generatePqcKeypair();
  const c = agreementCommitment(terms);
  const sig = pqcSign(kp.secretKey, approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, c));
  const otherRegistry = approvalMessage(CHAIN, EVM_CHAIN, "0x2222222222222222222222222222222222222222", BUYER, AGREEMENT_KEY, VERSION, c);
  void 0;
  assert.equal(pqcVerify(kp.publicKey, otherRegistry, sig), false);
});

test("negative: signature made for another participant's address fails", () => {
  const kp = generatePqcKeypair();
  const c = agreementCommitment(terms);
  // Supplier signs; the message binds BUYER's address (impersonation attempt).
  const sig = pqcSign(kp.secretKey, approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, c));
  // Verifying against SUPPLIER's key and SUPPLIER-bound message must fail.
  assert.equal(
    pqcVerify(kp.publicKey, approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, SUPPLIER, AGREEMENT_KEY, VERSION, c), sig),
    false,
  );
});

test("negative: wrong-length signature returns false without throwing", () => {
  const kp = generatePqcKeypair();
  const message = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, agreementCommitment(terms));
  assert.equal(pqcVerify(kp.publicKey, message, new Uint8Array(100)), false);
  assert.equal(pqcVerify(kp.publicKey, message, new Uint8Array(0)), false);
});

test("signature round-trips through hex encoding", () => {
  const kp = generatePqcKeypair();
  const message = approvalMessage(CHAIN, EVM_CHAIN, REGISTRY, BUYER, AGREEMENT_KEY, VERSION, agreementCommitment(terms));
  const sig = pqcSign(kp.secretKey, message);
  assert.equal(pqcVerify(kp.publicKey, message, unhex(hex(sig))), true);
});
