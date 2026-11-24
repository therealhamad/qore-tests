/**
 * Live negative test on Diana: approval-signature replay across agreements.
 *
 * ML-DSA-87 signing is deterministic (FIPS 204 §3.4, rnd=0), so re-signing
 * the agreement-1 v1 payload reproduces the EXACT signature bytes that were
 * accepted on-chain for agreement 1. We then create agreement 2 with the SAME
 * commitment and submit that signature: the contract must reject it because
 * the approval message binds the agreement key.
 *
 * Writes artifacts/live-replay-test.json.
 */
import { privateKeyToAccount } from "viem/accounts";
import { encodeFunctionData, decodeEventLog, type Address, type Hash } from "viem";
import { loadParticipants, byRole } from "../src/qorechain/accounts.js";
import { signAgreementCommitment } from "../src/qorechain/pq-signatures.js";
import { agreementCommitment } from "../src/agreements/commitments.js";
import { REGISTRY_ABI, publicClient, readAgreement } from "../src/agreements/registry-client.js";
import { openWindowMessage } from "../src/qorechain/authorization.js";
import { sendNative } from "../src/qorechain/hybrid-signing.js";
import { DIANA } from "../src/qorechain/config.js";
import { toHex } from "../src/qorechain/hex.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";

async function main() {
  const participants = await loadParticipants();
  const buyer = byRole(participants, "buyer");
  const supplier = byRole(participants, "supplier");
  const logistics = byRole(participants, "logistics");
  const dep = JSON.parse(await readFile("artifacts/deployment.json", "utf8"));
  const registry = dep.contracts.CoordinationRegistry.address as Address;
  const pc = publicClient();

  const fees = await pc.estimateFeesPerGas();
  const maxFee = fees.maxFeePerGas ?? (await pc.getGasPrice()) * 2n;
  const account = privateKeyToAccount(buyer.privateKey as `0x${string}`);
  async function sendTx(data: `0x${string}`, gas = 1_000_000n): Promise<Hash> {
    const hash = await account.signTransaction({
      to: registry, data, gas, chainId: DIANA.evmChainId,
      nonce: await pc.getTransactionCount({ address: account.address }),
      maxFeePerGas: maxFee, maxPriorityFeePerGas: 0n,
    });
    return (await pc.sendRawTransaction({ serializedTransaction: hash })) as Hash;
  }

  const termsV1 = {
    agreementId: "QC-POC-001", version: 1,
    buyer: buyer.evmAddress, supplier: supplier.evmAddress, logistics: logistics.evmAddress,
    product: "Component A", quantity: 100, unitPrice: "50000000", currency: "USDC",
    deliveryDeadline: "2026-12-15", conditions: "Buyer must confirm receipt.",
  };
  const commitment = toHex(agreementCommitment(termsV1)) as `0x${string}`;

  // The exact signature accepted on-chain for agreement 1 v1 (deterministic).
  const sig1 = signAgreementCommitment(buyer, registry, 1n, 1, termsV1);

  // Ensure a window is open for the buyer (the E2E window may have expired).
  const w = await (await import("../src/qorechain/authorization.js")).getWindow(buyer);
  if (!w.found || !w.live) {
    const res = await sendNative(buyer, [openWindowMessage(buyer, { blocks: 600, maxTxs: 6, maxValue: 3_000_000n, allowedTargets: [registry] })], { memo: "poc: replay-test window" });
    console.log(`window opened: ${res.transactionHash}`);
  }

  // Create agreement 2 with the SAME commitment.
  const createData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "createAgreement", args: ["QC-REPLAY-TEST", [buyer.evmAddress, supplier.evmAddress, logistics.evmAddress] as [Address, Address, Address], commitment] });
  const createHash = await sendTx(createData);
  const receipt = await pc.waitForTransactionReceipt({ hash: createHash });
  if (receipt.status !== "success") throw new Error("create failed");
  let key2 = 0n;
  for (const log of receipt.logs) {
    try {
      const d = decodeEventLog({ abi: REGISTRY_ABI, data: log.data, topics: log.topics });
      if (d.eventName === "AgreementCreated") key2 = d.args.agreementKey as bigint;
    } catch { /* other event */ }
  }
  console.log(`agreement 2 created: key=${key2} (same commitment as agreement 1)`);

  // Replay agreement 1's v1 approval signature against agreement 2.
  const replayData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "approve", args: [key2, 1, sig1.signature as `0x${string}`] });
  const replayHash = await sendTx(replayData);
  const replayReceipt = await pc.waitForTransactionReceipt({ hash: replayHash });
  const rejected = replayReceipt.status === "reverted";
  console.log(`replay tx ${replayHash} status=${replayReceipt.status} (reverted=rejected as expected)`);

  // Control: a FRESH signature for agreement 2 must be accepted.
  const sig2 = signAgreementCommitment(buyer, registry, key2, 1, termsV1);
  const okData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "approve", args: [key2, 1, sig2.signature as `0x${string}`] });
  const okHash = await sendTx(okData);
  const okReceipt = await pc.waitForTransactionReceipt({ hash: okHash });
  const controlOk = okReceipt.status === "success";
  console.log(`control (fresh sig for agreement 2): status=${okReceipt.status}`);

  const state2 = await readAgreement(registry, key2);
  const result = {
    ranAt: new Date().toISOString(),
    registry,
    agreement1Key: 1,
    agreement2Key: String(key2),
    replaySignatureHex: sig1.signature.slice(0, 20) + "…(4627 bytes, identical to the agreement-1 approval)",
    replayTxHash: replayHash,
    replayRejected: rejected,
    controlTxHash: okHash,
    controlAccepted: controlOk,
    agreement2StateAfter: state2.stateName,
    verdict: rejected && controlOk ? "PASS: replay rejected, fresh signature accepted" : "FAIL",
  };
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/live-replay-test.json", JSON.stringify(result, null, 2) + "\n");
  console.log(`\nverdict: ${result.verdict}`);
  if (result.verdict !== "PASS") process.exit(1);
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
