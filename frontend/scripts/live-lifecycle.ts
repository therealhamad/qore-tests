/**
 * Live end-to-end lifecycle test against the running workspace API.
 *
 * Drives the COMPLETE agreement lifecycle through the application's own HTTP
 * endpoints (the same path the UI uses) on a FRESH agreement:
 *
 *   1. Open bounded EVM authorization windows for all participants.
 *   2. Create an agreement (canonical terms → SHAKE-256 commitment → tx).
 *   3. Collect all three independent ML-DSA-87 approvals → Active.
 *   4. Open a dispute (delivery shortfall) → Disputed.
 *   5. Resolve unanimously with renegotiation → stays Disputed.
 *   6. Amend to the renegotiated terms → new version, PendingApprovals.
 *   7. Collect fresh approvals for the new version → Active.
 *   8. Confirm completion ×3 → Completed.
 *
 * Every step verifies the resulting state through contract read-backs returned
 * by the API. The known-good demo agreement #1 is never touched.
 *
 * Usage: start the app (npm run build && npm run start -- -p 3003), then
 *   BASE_URL=http://localhost:3003 npm run test:live
 */
import { writeFile, mkdir } from "node:fs/promises";

const BASE = process.env.BASE_URL ?? "http://localhost:3003";
const BUYER = "0xf69bA366e2fF32497662b987983D31239DC07203";
const SUPPLIER = "0x0cB435445E6D8ce3EF5ec74D9576D0ddd4D63C1D";
const LOGISTICS = "0x09eBacdfdDaA0cAd9Aeec4c0FFBa80B22ac4730D";

interface Step {
  step: string;
  ok: boolean;
  detail: string;
  txHash?: string;
}
const steps: Step[] = [];
function record(step: string, ok: boolean, detail: string, txHash?: string) {
  steps.push({ step, ok, detail, txHash });
  console.log(`[${ok ? "OK" : "FAIL"}] ${step} — ${detail}${txHash ? ` tx=${txHash}` : ""}`);
  if (!ok) throw new Error(`step failed: ${step}: ${detail}`);
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  const body = (await res.json()) as T & { error?: string };
  return body;
}

async function action(key: string, body: Record<string, unknown>) {
  return api<{ ok: boolean; txHash?: string; error?: string; stateAfter?: Record<string, unknown> }>(
    `/api/agreements/${key}/actions`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
  );
}

async function readAgreement(key: string) {
  return api<{
    agreement?: {
      state: string;
      currentVersion: number;
      disputeNonce: number;
      versions: { version: number; approvalCount: number; requiredApprovals: number; completionConfirmations: string[] }[];
    };
    error?: string;
  }>(`/api/agreements/${key}`);
}

async function main() {
  const reference = `QC-LIVE-${Date.now()}`;
  console.log(`\n=== live lifecycle on ${BASE} · reference ${reference} ===`);

  // 0. Windows for every participant (the chain gates the EVM lane).
  for (const [role, addr] of [
    ["buyer", BUYER],
    ["supplier", SUPPLIER],
    ["logistics", LOGISTICS],
  ] as const) {
    const w = await api<{ ok: boolean; openTxHash?: string; error?: string; window?: { live: boolean } }>(
      "/api/windows",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ actor: addr }) },
    );
    record(`open window (${role})`, Boolean(w.ok) && Boolean(w.window?.live), `live=${w.window?.live}`, w.openTxHash);
  }

  // 1. Create.
  const created = await api<{ ok: boolean; agreementKey?: string; txHash?: string; error?: string }>("/api/agreements", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor: BUYER,
      title: "Live lifecycle test agreement",
      reference,
      category: "Procurement",
      description: "Created by the Phase 2 live lifecycle test.",
      participants: [
        { address: BUYER, role: "Buyer", displayName: "Meridian Fabrication Ltd." },
        { address: SUPPLIER, role: "Supplier", displayName: "Halden Precision Works" },
        { address: LOGISTICS, role: "Logistics provider", displayName: "Corrida Freight Partners" },
      ],
      terms: {
        product: "Component B",
        quantity: 80,
        unitPrice: "40",
        currency: "USDC",
        deliveryDeadline: "2027-03-31",
        conditions: "Buyer must confirm receipt.",
      },
    }),
  });
  record("create agreement", Boolean(created.ok) && Boolean(created.agreementKey), `key=${created.agreementKey}`, created.txHash);
  const key = created.agreementKey!;

  let state = await readAgreement(key);
  record(
    "read-back: Draft",
    state.agreement?.state === "Draft" && state.agreement?.currentVersion === 1,
    `state=${state.agreement?.state} v${state.agreement?.currentVersion}`,
  );

  // 2. Approvals v1 (each participant independently).
  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(key, { kind: "approve", actor: addr });
    record(`approve v1 (${role})`, Boolean(r.ok), `state=${r.stateAfter?.state} approvals=${r.stateAfter?.approvalCount}/3`, r.txHash);
    if (role === "buyer") {
      // Duplicate approval must be rejected before any transaction is sent.
      const dup = await action(key, { kind: "approve", actor: BUYER });
      record("duplicate approval rejected", !dup.ok && !dup.txHash, dup.error ?? "");
    }
  }
  state = await readAgreement(key);
  record("read-back: Active after unanimous v1 approvals", state.agreement?.state === "Active", `state=${state.agreement?.state}`);

  // 3. Dispute (logistics reports delivery shortfall).
  const dispute = await action(key, {
    kind: "open-dispute",
    actor: LOGISTICS,
    reason: `delivery-confirmed-74-of-80`,
    category: "Delivery shortfall",
    evidenceNote: "GRN-LIVE-001 (application-side)",
  });
  record("open dispute", Boolean(dispute.ok), `state=${dispute.stateAfter?.state}`, dispute.txHash);
  state = await readAgreement(key);
  record(
    "read-back: Disputed, nonce 1",
    state.agreement?.state === "Disputed" && state.agreement?.disputeNonce === 1,
    `state=${state.agreement?.state} nonce=${state.agreement?.disputeNonce}`,
  );

  // 4. Unanimous resolution → renegotiate (stays Disputed).
  const resolve = await action(key, { kind: "resolve-dispute", actor: BUYER, resumeActive: false });
  record("resolve dispute → renegotiation authorised", Boolean(resolve.ok), `state=${resolve.stateAfter?.state}`, resolve.txHash);
  state = await readAgreement(key);
  record("read-back: still Disputed after renegotiation decision", state.agreement?.state === "Disputed", `state=${state.agreement?.state}`);

  // The same dispute instance cannot be resolved twice.
  const reResolve = await action(key, { kind: "resolve-dispute", actor: BUYER, resumeActive: false });
  record("double resolution rejected", !reResolve.ok && !reResolve.txHash, reResolve.error ?? "");

  // 5. Amend to 74 units / same unit price.
  const amend = await action(key, { kind: "amend", actor: BUYER, newQuantity: 74, newUnitPriceMicros: "40000000" });
  record("amend to v2 (74 units)", Boolean(amend.ok), `state=${amend.stateAfter?.state} v${amend.stateAfter?.version}`, amend.txHash);
  state = await readAgreement(key);
  record(
    "read-back: PendingApprovals on v2 with zero carried-over approvals",
    state.agreement?.state === "PendingApprovals" &&
      state.agreement?.currentVersion === 2 &&
      state.agreement?.versions[1]?.approvalCount === 0,
    `state=${state.agreement?.state} v${state.agreement?.currentVersion} approvals=${state.agreement?.versions[1]?.approvalCount}`,
  );

  // 6. Fresh approvals for v2.
  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(key, { kind: "approve", actor: addr });
    record(`approve v2 (${role})`, Boolean(r.ok), `approvals=${r.stateAfter?.approvalCount}/3`, r.txHash);
  }
  state = await readAgreement(key);
  record("read-back: Active on v2", state.agreement?.state === "Active" && state.agreement?.currentVersion === 2, `state=${state.agreement?.state}`);

  // 7. Negative checks (no txs expected to succeed).
  const dupApprove = await action(key, { kind: "approve", actor: BUYER });
  record("duplicate approval rejected", !dupApprove.ok && !dupApprove.txHash, dupApprove.error ?? "");
  const outsider = await action(key, {
    kind: "approve",
    actor: "0x0000000000000000000000000000000000000009",
  });
  record("non-participant rejected", !outsider.ok && !outsider.txHash, outsider.error ?? "");

  // 8. Completion ×3.
  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(key, { kind: "confirm-completion", actor: addr });
    record(`confirm completion (${role})`, Boolean(r.ok), `confirmations=${r.stateAfter?.completionConfirmations}/3`, r.txHash);
  }
  state = await readAgreement(key);
  record("read-back: Completed", state.agreement?.state === "Completed", `state=${state.agreement?.state}`);

  const dupConfirm = await action(key, { kind: "confirm-completion", actor: BUYER });
  record("duplicate completion confirmation rejected", !dupConfirm.ok && !dupConfirm.txHash, dupConfirm.error ?? "");

  // 9. Terms verification: stored record must verify against the on-chain v2 commitment.
  const full = await api<{ agreement?: { versions: { version: number; termsProvenance: string; terms: { quantity: number } | null }[] } }>(
    `/api/agreements/${key}`,
  );
  const v2 = full.agreement?.versions.find((v) => v.version === 2);
  record(
    "terms record verified against on-chain commitment (v2)",
    v2?.termsProvenance === "verified-off-chain" && v2?.terms?.quantity === 74,
    `provenance=${v2?.termsProvenance} quantity=${v2?.terms?.quantity}`,
  );

  console.log(`\n=== ${steps.length} steps, all passed. Agreement key ${key} (${reference}) ===`);
  const out = {
    reference,
    agreementKey: key,
    steps,
    finishedAt: new Date().toISOString(),
  };
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/live-lifecycle.json", JSON.stringify(out, null, 2) + "\n");
  console.log("written to frontend/artifacts/live-lifecycle.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
