/**
 * Phase K — end-to-end three-participant agreement scenario on Diana.
 *
 * Scenario (QC-POC-001): 100 units × 50 USDC; delivery confirms 92 units;
 * parties amend to 92 units / 4,600 USDC; agreement completes.
 *
 * Every approval, dispute resolution and completion confirmation is an
 * individual ML-DSA-87 signature made with the participant's own key and
 * verified on-chain through the pqcVerify precompile against the participant's
 * registered key. EVM transactions are admitted by the chain only inside each
 * participant's bounded EVM authorization window (opened hybrid-signed).
 *
 * Requires: participants created + funded, PQ keys registered, contracts
 * deployed. Writes artifacts/e2e-scenario.json.
 */
import { privateKeyToAccount } from "viem/accounts";
import { decodeEventLog, encodeFunctionData, type Address, type Hash } from "viem";
import { loadParticipants, byRole, type Participant } from "../src/qorechain/accounts.js";
import { toHex } from "../src/qorechain/hex.js";
import { agreementCommitment } from "../src/agreements/commitments.js";
import { signAgreementCommitment, signDisputeResolution, signCompletionConfirmation, verifyAgreementCommitmentLocally } from "../src/qorechain/pq-signatures.js";
import { REGISTRY_ABI, publicClient, readAgreement } from "../src/agreements/registry-client.js";
import { openWindowMessage } from "../src/qorechain/authorization.js";
import { sendNative } from "../src/qorechain/hybrid-signing.js";
import { DIANA, type Role } from "../src/qorechain/config.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";

interface Step {
  step: string;
  ok: boolean;
  detail: string;
  txHash?: string;
  gasUsed?: string;
}

const steps: Step[] = [];
function record(step: string, ok: boolean, detail: string, txHash?: string, gasUsed?: string) {
  steps.push({ step, ok, detail, txHash, gasUsed });
  console.log(`[${ok ? "OK" : "FAIL"}] ${step} — ${detail}${txHash ? ` tx=${txHash}` : ""}`);
}
async function main() {
  const participants = await loadParticipants();
  const buyer = byRole(participants, "buyer");
  const supplier = byRole(participants, "supplier");
  const logistics = byRole(participants, "logistics");
  const byAddress = new Map<string, Participant>(participants.map((p) => [p.evmAddress.toLowerCase(), p]));

  const dep = JSON.parse(await readFile("artifacts/deployment.json", "utf8"));
  const registry = dep.contracts.CoordinationRegistry.address as Address;
  const pc = publicClient();

  const wallets = new Map<Role, ReturnType<typeof mkWallet>>();
  function mkWallet(p: Participant) {
    const account = privateKeyToAccount(p.privateKey as `0x${string}`);
    return { account, send: async (data: { to: Address; data: `0x${string}`; gas?: bigint }) => {
      // EIP-1559 fees from the node (the window decrements by
      // gasLimit × maxFeePerGas, so the window cap must be sized for it).
      const fees = await pc.estimateFeesPerGas();
      const hash = await account.signTransaction({
        to: data.to,
        data: data.data,
        gas: data.gas ?? 1_000_000n,
        nonce: await pc.getTransactionCount({ address: account.address }),
        chainId: DIANA.evmChainId,
        maxFeePerGas: fees.maxFeePerGas ?? (await pc.getGasPrice()) * 2n,
        maxPriorityFeePerGas: fees.maxPriorityFeePerGas ?? 0n,
      });
      return (await pc.sendRawTransaction({ serializedTransaction: hash })) as Hash;
    } };
  }
  for (const p of participants) wallets.set(p.role, mkWallet(p));

  async function sendTx(role: Role, to: Address, data: `0x${string}`, gas = 1_000_000n): Promise<{ hash: Hash; gasUsed: string }> {
    const w = wallets.get(role)!;
    const hash = await w.send({ to, data, gas });
    const receipt = await pc.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`tx failed: ${hash}`);
    return { hash, gasUsed: String(receipt.gasUsed) };
  }

  console.log(`\n=== E2E scenario QC-POC-001 on ${DIANA.nativeChainId} ===`);
  console.log(`registry: ${registry}`);

  // ── 0. Open fresh EVM windows for all participants (hybrid-signed). ──
  // The window decrements maxValue by gasLimit × maxFeePerGas per tx
  // (~255k uqor at 1M gas), so the cap must cover all calls in the scenario.
  for (const p of participants) {
    const res = await sendNative(
      p,
      [openWindowMessage(p, { blocks: 1200, maxTxs: 12, maxValue: 5_000_000n, allowedTargets: [registry] })],
      { memo: "poc:e2e window" },
    );
    record(`open window (${p.role})`, true, `blocks=1200 maxTxs=12 maxValue=5000000uqor targets=[registry]`, res.transactionHash);
  }

  // ── 1-2. Buyer creates version 1 (100 units). ──
  const termsV1 = {
    agreementId: "QC-POC-001",
    version: 1,
    buyer: buyer.evmAddress,
    supplier: supplier.evmAddress,
    logistics: logistics.evmAddress,
    product: "Component A",
    quantity: 100,
    unitPrice: "50000000", // 50 USDC in 6-decimal micro units
    currency: "USDC",
    deliveryDeadline: "2026-12-15",
    conditions: "Buyer must confirm receipt.",
  };
  const commitmentV1 = toHex(agreementCommitment(termsV1)) as Hash;
  record("commitment v1 (SHAKE-256)", true, `commitment=${commitmentV1}`);

  const createData = encodeFunctionData({
    abi: REGISTRY_ABI,
    functionName: "createAgreement",
    args: ["QC-POC-001", [buyer.evmAddress, supplier.evmAddress, logistics.evmAddress] as [Address, Address, Address], commitmentV1],
  });
  const create = await sendTx("buyer", registry, createData);
  const agreementKey = await readKeyFromCreate(create.hash);
  record("buyer creates agreement v1", true, `agreementKey=${agreementKey}`, create.hash, create.gasUsed);

  // ── 3-5. Each participant signs and approves v1. ──
  // The approval signature binds (chain, registry, participant, agreementKey,
  // version, commitment) — replay-proof across agreements/versions/registries.
  for (const role of ["buyer", "supplier", "logistics"] as Role[]) {
    const p = byRole(participants, role);
    const sig = signAgreementCommitment(p, registry, agreementKey, 1, termsV1);
    const localOk = verifyAgreementCommitmentLocally(sig);
    // Byte-level cross-check with the contract's own message builder.
    const contractMsg = await pc.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "approvalMessage", args: [agreementKey, 1, p.evmAddress as Address] });
    const msgMatches = contractMsg.toLowerCase() === sig.message.toLowerCase();
    const data = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "approve", args: [agreementKey, 1, sig.signature as `0x${string}`] });
    const r = await sendTx(role, registry, data);
    record(`approve v1 (${role})`, localOk && msgMatches, `localVerify=${localOk} contractMsgMatches=${msgMatches}`, r.hash, r.gasUsed);
  }

  // ── 6. Agreement active. ──
  let state = await readAgreement(registry, agreementKey);
  record("agreement active", state.stateName === "Active", `state=${state.stateName} version=${state.currentVersion}`);

  // ── 7. Logistics submits the delivery record on-chain. ──
  // The POC records the confirmed quantity as the dispute reason tag (a short
  // ASCII tag); confidential detail stays off-chain. The discrepancy is what
  // matters on-chain and what drives the amendment.
  const dData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "openDispute", args: [agreementKey, "delivery-confirmed-92-of-100"] });
  const dTx = await sendTx("logistics", registry, dData);
  record("logistics reports delivery: 92 of 100 units confirmed", true, "reason=delivery-confirmed-92-of-100", dTx.hash, dTx.gasUsed);

  // ── 8-9. Agreement is DISPUTED (nonce incremented by openDispute). ──
  state = await readAgreement(registry, agreementKey);
  const disputeNonce = Number(await pc.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "disputeNonce", args: [agreementKey] }));
  record("agreement disputed", state.stateName === "Disputed", `reason=${state.disputeReason} disputeNonce=${disputeNonce}`);

  // ── 9a. Unanimous nonce-bound resolution: renegotiate. ──
  // Each participant signs the CURRENT dispute instance (nonce + version +
  // commitment + choice); signatures from an earlier dispute would fail.
  const resSigs = [
    signDisputeResolution(byRole(participants, "buyer"), registry, agreementKey, disputeNonce, state.currentVersion, state.currentCommitment, false),
    signDisputeResolution(byRole(participants, "supplier"), registry, agreementKey, disputeNonce, state.currentVersion, state.currentCommitment, false),
    signDisputeResolution(byRole(participants, "logistics"), registry, agreementKey, disputeNonce, state.currentVersion, state.currentCommitment, false),
  ] as [`0x${string}`, `0x${string}`, `0x${string}`];
  const resData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "resolveDispute", args: [agreementKey, false, resSigs] });
  const resTx = await sendTx("buyer", registry, resData);
  const stateAfterResolve = await readAgreement(registry, agreementKey);
  record("unanimous resolution: renegotiate (stays Disputed)", stateAfterResolve.stateName === "Disputed", "all 3 ML-DSA resolution signatures verified on-chain", resTx.hash, resTx.gasUsed);

  // ── 10-11. Amend to v2: quantity 92, total 4,600 USDC. ──
  const termsV2 = { ...termsV1, version: 2, quantity: 92, unitPrice: "50000000" };
  const commitmentV2 = toHex(agreementCommitment(termsV2)) as Hash;
  const amendData = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "amendAgreement", args: [agreementKey, commitmentV2] });
  const amend = await sendTx("buyer", registry, amendData);
  record("amend to v2 (92 units / 4600 USDC)", true, `commitment=${commitmentV2}`, amend.hash, amend.gasUsed);

  state = await readAgreement(registry, agreementKey);
  record("v1 approvals invalidated", state.approvalCount === 0 && state.currentVersion === 2, `version=${state.currentVersion} approvals=${state.approvalCount} state=${state.stateName}`);

  // ── 12. Required participants authorize v2 (fresh signatures bound to v2). ──
  for (const role of ["buyer", "supplier", "logistics"] as Role[]) {
    const p = byRole(participants, role);
    const sig = signAgreementCommitment(p, registry, agreementKey, 2, termsV2);
    const contractMsg = await pc.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "approvalMessage", args: [agreementKey, 2, p.evmAddress as Address] });
    const msgMatches = contractMsg.toLowerCase() === sig.message.toLowerCase();
    const data = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "approve", args: [agreementKey, 2, sig.signature as `0x${string}`] });
    const r = await sendTx(role, registry, data);
    record(`approve v2 (${role})`, msgMatches, `contractMsgMatches=${msgMatches}`, r.hash, r.gasUsed);
  }

  state = await readAgreement(registry, agreementKey);
  record("agreement active again", state.stateName === "Active", `state=${state.stateName} version=${state.currentVersion}`);

  // ── 13-14. Completion confirmations. ──
  for (const role of ["buyer", "supplier", "logistics"] as Role[]) {
    const p = byRole(participants, role);
    const sig = signCompletionConfirmation(p, registry, Number(agreementKey), state.currentVersion, commitmentV2);
    const data = encodeFunctionData({ abi: REGISTRY_ABI, functionName: "confirmCompletion", args: [agreementKey, sig as `0x${string}`] });
    const r = await sendTx(role, registry, data);
    record(`confirm completion (${role})`, true, `version=${state.currentVersion}`, r.hash, r.gasUsed);
  }

  state = await readAgreement(registry, agreementKey);
  record("agreement completed", state.stateName === "Completed", `state=${state.stateName} version=${state.currentVersion}`);

  // Final on-chain reads for the report.
  const final = {
    agreementKey: String(agreementKey),
    ...JSON.parse(JSON.stringify(state, (_, v) => (typeof v === "bigint" ? String(v) : v))),
    steps,
    finishedAt: new Date().toISOString(),
  };
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/e2e-scenario.json", JSON.stringify(final, null, 2) + "\n");
  console.log("\nE2E report written to artifacts/e2e-scenario.json");
}

async function readKeyFromCreate(hash: Hash): Promise<bigint> {
  const pc = publicClient();
  const receipt = await pc.waitForTransactionReceipt({ hash });
  for (const log of receipt.logs) {
    try {
      const decoded = decodeEventLog({ abi: REGISTRY_ABI, data: log.data, topics: log.topics });
      if (decoded.eventName === "AgreementCreated") return decoded.args.agreementKey as bigint;
    } catch {
      // not a registry event
    }
  }
  throw new Error("AgreementCreated event not found");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
