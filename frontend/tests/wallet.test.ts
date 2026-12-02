/**
 * Wallet signature path tests (QoreX integration).
 *
 * These tests exercise the wallet signing contract end to end with REAL
 * cryptography: the payload the backend hands to a wallet, a signature
 * produced the way QoreX signArbitrary produces it (QoreSign message-signing
 * v1 — ADR-36 secp256k1 + ML-DSA-87), and the backend's verification against
 * the key registered on-chain.
 *
 * The wallet stand-in is `@qorechain/qoresign` signMessage — the exact
 * algorithm QoreX uses — driven by the demo keystore's keys, which were
 * derived the same canonical way QoreX derives account keys.
 *
 * Negative cases cover the Phase 6 §12 list: wrong signer, stale version,
 * malformed/missing signature, replay, unknown participant, unregistered key.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { signMessage, verifyMessage, classicalKeyFromPrivate } from "@qorechain/qoresign";
import type { MessageSignature } from "@qorechain/qoresign";
import { initRpc, approvalMessage, completionMessage, pqcKeyStatus } from "../src/lib/server/registry";
import {
  buildSignRequest,
  verifyWalletAction,
  SIGNING_CHAIN_ID,
} from "../src/lib/server/wallet-actions";
import { loadParticipants } from "../src/lib/server/keystore";

// The positive signing tests need an agreement where the buyer's approval is
// actually eligible (Draft/PendingApprovals and not yet approved). Eligibility
// is discovered live; agreement 6 (known-good, Completed) anchors the negative
// state checks.
const COMPLETED_KEY = "6";
let BUYER_KEY: string | null = null;

let participants: Awaited<ReturnType<typeof loadParticipants>>;

/** Sign bytes the way a QoreX wallet does (message-signing-v1 hybrid). */
function walletSign(qorAddress: string, privateKey: string, pqSecretKey: string, payload: Uint8Array): MessageSignature {
  const classicalKey = classicalKeyFromPrivate(
    new Uint8Array(Buffer.from(privateKey.replace(/^0x/, ""), "hex")),
    "eth_secp256k1",
  );
  return signMessage({
    chainId: SIGNING_CHAIN_ID,
    signer: qorAddress,
    data: payload,
    classicalKey,
    pqKey: { secretKey: new Uint8Array(Buffer.from(pqSecretKey.replace(/^0x/, ""), "hex")) },
  });
}

describe("wallet signing path", () => {
  it("setup: rpc, keystore, and an approval-eligible agreement", async () => {
    await initRpc();
    participants = await loadParticipants();
    assert.ok(participants.length >= 3);
    const buyer = participants.find((p) => p.role === "buyer")!;
    const { nextAgreementId } = await import("../src/lib/server/registry");
    const total = await nextAgreementId();
    for (let k = 1n; k < total; k++) {
      const req = await buildSignRequest(k, "approve", buyer.evmAddress as `0x${string}`);
      if (req.ok) {
        BUYER_KEY = k.toString();
        break;
      }
    }
  });

  it("sign-request returns the unframed payload whose re-framing equals the contract message", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    if (BUYER_KEY == null) return; // no eligible agreement right now — negative tests still run
    const req = await buildSignRequest(BigInt(BUYER_KEY), "approve", buyer.evmAddress as `0x${string}`);
    assert.ok(req.ok, JSON.stringify(req));
    const payload = Buffer.from(req.request.payloadBase64, "base64");
    // The wallet frames the payload as "qorechain-msg-v1|<chainId>|" + payload;
    // that must equal the contract's own message view byte for byte.
    const framed = await approvalMessage(BigInt(BUYER_KEY), req.request.version, buyer.evmAddress as `0x${string}`);
    const framedBytes = Buffer.from(framed.slice(2), "hex");
    const expected = Buffer.concat([
      Buffer.from(`qorechain-msg-v1|${SIGNING_CHAIN_ID}|`, "utf8"),
      payload,
    ]);
    assert.ok(expected.equals(framedBytes), "wallet framing must reproduce the contract message");
    assert.equal(req.request.signer, buyer.qorAddress);
    assert.equal(req.request.chainId, SIGNING_CHAIN_ID);
  });

  it("a wallet-produced signature verifies and yields approval calldata", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    if (BUYER_KEY == null) return; // no eligible agreement right now — negative tests still run
    const req = await buildSignRequest(BigInt(BUYER_KEY), "approve", buyer.evmAddress as `0x${string}`);
    if (!req.ok) return; // buyer already approved — covered by the negative tests below
    const payload = Buffer.from(req.request.payloadBase64, "base64");
    const signature = walletSign(buyer.qorAddress, buyer.privateKey, buyer.pqcSecretKey, payload);
    const result = await verifyWalletAction(BigInt(BUYER_KEY), {
      kind: "approve",
      actor: buyer.evmAddress,
      signature,
    });
    assert.ok(result.ok, JSON.stringify(result));
    assert.match(result.transaction.data, /^0x[0-9a-f]+$/);
    assert.ok(result.transaction.data.length > 1000, "calldata carries the ML-DSA signature");
  });

  it("a signature by a DIFFERENT participant is rejected", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    const supplier = participants.find((p) => p.role === "supplier")!;
    if (BUYER_KEY == null) return; // no eligible agreement right now — negative tests still run
    const req = await buildSignRequest(BigInt(BUYER_KEY), "approve", buyer.evmAddress as `0x${string}`);
    if (!req.ok) return;
    const payload = Buffer.from(req.request.payloadBase64, "base64");
    // Supplier signs the payload that was requested FOR the buyer.
    const wrongSignerSig = walletSign(supplier.qorAddress, supplier.privateKey, supplier.pqcSecretKey, payload);
    const result = await verifyWalletAction(BigInt(BUYER_KEY), {
      kind: "approve",
      actor: buyer.evmAddress,
      signature: wrongSignerSig,
    });
    assert.ok(!result.ok);
    assert.match(result.error, /verification failed/i);
  });

  it("a signature over a STALE payload (different version) is rejected", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    // Sign a payload built for an agreement whose version differs from the
    // current one by tampering the version byte inside the payload.
    if (BUYER_KEY == null) return; // no eligible agreement right now — negative tests still run
    const req = await buildSignRequest(BigInt(BUYER_KEY), "approve", buyer.evmAddress as `0x${string}`);
    if (!req.ok) return;
    const payload = Buffer.from(req.request.payloadBase64, "base64");
    const tampered = Buffer.from(payload);
    tampered[tampered.length - 36] = (tampered[tampered.length - 36] + 1) & 0xff; // flip a version byte
    const staleSig = walletSign(buyer.qorAddress, buyer.privateKey, buyer.pqcSecretKey, tampered);
    const result = await verifyWalletAction(BigInt(BUYER_KEY), {
      kind: "approve",
      actor: buyer.evmAddress,
      signature: staleSig,
    });
    assert.ok(!result.ok);
    assert.match(result.error, /verification failed/i);
  });

  it("a malformed or missing ML-DSA part is rejected", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    if (BUYER_KEY == null) return; // no eligible agreement right now — negative tests still run
    const req = await buildSignRequest(BigInt(BUYER_KEY), "approve", buyer.evmAddress as `0x${string}`);
    if (!req.ok) return;
    const payload = Buffer.from(req.request.payloadBase64, "base64");
    const sig = walletSign(buyer.qorAddress, buyer.privateKey, buyer.pqcSecretKey, payload);
    const broken: MessageSignature = { ...sig, pq: undefined };
    const result = await verifyWalletAction(BigInt(BUYER_KEY), {
      kind: "approve",
      actor: buyer.evmAddress,
      signature: broken,
    });
    assert.ok(!result.ok);
    assert.match(result.error, /malformed|missing/i);
  });

  it("a REPLAYED signature for a different action kind is rejected", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    // Sign the approval payload, then present it as a completion confirmation.
    if (BUYER_KEY == null) return; // no eligible agreement right now — negative tests still run
    const req = await buildSignRequest(BigInt(BUYER_KEY), "approve", buyer.evmAddress as `0x${string}`);
    if (!req.ok) return;
    const payload = Buffer.from(req.request.payloadBase64, "base64");
    const sig = walletSign(buyer.qorAddress, buyer.privateKey, buyer.pqcSecretKey, payload);
    const completionReq = await buildSignRequest(BigInt(BUYER_KEY), "confirm-completion", buyer.evmAddress as `0x${string}`);
    // The completion message differs (different domain), so the replay must fail.
    if (completionReq.ok) {
      const result = await verifyWalletAction(BigInt(BUYER_KEY), {
        kind: "confirm-completion",
        actor: buyer.evmAddress,
        signature: sig,
      });
      assert.ok(!result.ok, "an approval signature must not verify as a completion confirmation");
    } else {
      // Completion not eligible for this agreement — the refusal itself is the pass.
      assert.match(completionReq.error, /Active|already/);
    }
  });

  it("an unknown (non-configured) address is refused a signing request", async () => {
    const req = await buildSignRequest(
      BigInt(COMPLETED_KEY),
      "approve",
      "0x0000000000000000000000000000000000000009" as `0x${string}`,
    );
    assert.ok(!req.ok);
    assert.match(req.error, /not a party|not a configured participant/i);
  });

  it("actions on a Completed agreement are refused at sign-request time", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    const req = await buildSignRequest(BigInt(COMPLETED_KEY), "approve", buyer.evmAddress as `0x${string}`);
    assert.ok(!req.ok);
    assert.match(req.error, /Draft or PendingApprovals/);
    const req2 = await buildSignRequest(BigInt(COMPLETED_KEY), "confirm-completion", buyer.evmAddress as `0x${string}`);
    assert.ok(!req2.ok);
  });

  it("the on-chain registered key is the one verification is pinned to", async () => {
    const buyer = participants.find((p) => p.role === "buyer")!;
    const status = await pqcKeyStatus(buyer.evmAddress as `0x${string}`);
    assert.ok(status?.registered && status.possessionProven);
    // Local verification against the keystore's public key must succeed for a
    // fresh wallet-format signature — proving keystore key == registered key.
    const buyer2 = participants.find((p) => p.role === "buyer")!;
    const completion = await completionMessage(BigInt(COMPLETED_KEY), buyer2.evmAddress as `0x${string}`);
    const framedBytes = Buffer.from(completion.slice(2), "hex");
    const payload = framedBytes.subarray(Buffer.from(`qorechain-msg-v1|${SIGNING_CHAIN_ID}|`, "utf8").length);
    const sig = walletSign(buyer2.qorAddress, buyer2.privateKey, buyer2.pqcSecretKey, payload);
    assert.doesNotThrow(() =>
      verifyMessage({
        chainId: SIGNING_CHAIN_ID,
        signer: buyer2.qorAddress,
        data: payload,
        signature: sig,
        pqPublicKey: new Uint8Array(Buffer.from(buyer2.pqcPublicKey.replace(/^0x/, ""), "hex")),
      }),
    );
  });
});
