/**
 * Qord 3-minute demo preparation.
 *
 * Prepares two agreements through the application's own action pipeline
 * (the same code path the UI uses) — every step is a real signed transaction
 * with a verified receipt and a contract read-back:
 *
 *   Agreement A ("QC-DEMO-A2"): 100 units x $50 USD, fully approved v1,
 *     dispute opened by logistics (delivered-92-of-100) — the live-demo
 *     subject, left in the Disputed state.
 *
 *   Agreement B ("QC-DEMO-B2"): identical terms driven through the COMPLETE
 *     lifecycle to Completed v2 — the closing reference agreement.
 *
 * The known-good agreement #1 is never touched. All signing uses the
 * disclosed server-held demo keys; nothing is fabricated.
 *
 * Usage: start the app (PORT=3003 npm run start), then
 *   BASE_URL=http://localhost:3003 npx tsx scripts/demo-prep.ts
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
  return (await res.json()) as T & { error?: string };
}

async function action(key: string, body: Record<string, unknown>) {
  return api<{ ok: boolean; txHash?: string; error?: string; stateAfter?: Record<string, unknown> }>(
    `/api/agreements/${key}/actions`,
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
}

const PARTICIPANTS = [
  { address: BUYER, role: "Buyer", displayName: "Meridian Fabrication Ltd." },
  { address: SUPPLIER, role: "Supplier", displayName: "Halden Precision Works" },
  { address: LOGISTICS, role: "Logistics provider", displayName: "Corrida Freight Partners" },
];

const TERMS = {
  product: "Component A",
  quantity: 100,
  unitPrice: "50",
  currency: "USD",
  deliveryDeadline: "2027-06-30",
  conditions: "Buyer confirms receipt at delivery dock.",
};

async function createAgreement(reference: string, title: string, description: string) {
  return api<{ ok: boolean; agreementKey?: string; txHash?: string; error?: string }>("/api/agreements", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      actor: BUYER,
      title,
      reference,
      category: "Procurement",
      description,
      participants: PARTICIPANTS,
      terms: TERMS,
    }),
  });
}

const DISPUTE = {
  kind: "open-dispute",
  actor: LOGISTICS,
  reason: "delivered-92-of-100",
  category: "Delivery shortfall",
  evidenceNote: "GRN-0092 - 92 of 100 units received at dock 4 (application-side)",
};

async function main() {
  console.log(`\n=== Qord demo prep on ${BASE} ===`);

  // 0. Fresh authorization windows for every participant (the chain gates the
  //    EVM lane; opening replaces any expired window and resets the budget).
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

  // ---- Agreement A: the live-demo subject (Disputed, v1 fully approved) ----
  const a = await createAgreement(
    "QC-DEMO-A2",
    "Component A supply agreement",
    "Demo agreement A — prepared in the Disputed state for the live resolution, amendment and fresh-approval walkthrough.",
  );
  record("A: create agreement (100 x $50 USD)", Boolean(a.ok) && Boolean(a.agreementKey), `key=${a.agreementKey}`, a.txHash);
  const keyA = a.agreementKey!;

  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(keyA, { kind: "approve", actor: addr });
    record(`A: approve v1 (${role})`, Boolean(r.ok), `approvals=${r.stateAfter?.approvalCount}/3`, r.txHash);
  }
  const d = await action(keyA, DISPUTE);
  record("A: open dispute (logistics, delivered-92-of-100)", Boolean(d.ok), `state=${d.stateAfter?.state}`, d.txHash);

  // ---- Agreement B: the completed reference (full lifecycle) ---------------
  const b = await createAgreement(
    "QC-DEMO-B2",
    "Component A supply agreement",
    "Demo agreement B — the complete lifecycle reference: approvals, dispute, unanimous renegotiation, amendment, fresh approvals and completion.",
  );
  record("B: create agreement (100 x $50 USD)", Boolean(b.ok) && Boolean(b.agreementKey), `key=${b.agreementKey}`, b.txHash);
  const keyB = b.agreementKey!;

  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(keyB, { kind: "approve", actor: addr });
    record(`B: approve v1 (${role})`, Boolean(r.ok), `approvals=${r.stateAfter?.approvalCount}/3`, r.txHash);
  }
  const dB = await action(keyB, DISPUTE);
  record("B: open dispute (logistics)", Boolean(dB.ok), `state=${dB.stateAfter?.state}`, dB.txHash);

  const res = await action(keyB, { kind: "resolve-dispute", actor: BUYER, resumeActive: false });
  record("B: unanimous resolution -> renegotiation authorised", Boolean(res.ok), `state=${res.stateAfter?.state}`, res.txHash);

  const amend = await action(keyB, { kind: "amend", actor: BUYER, newQuantity: 92, newUnitPriceMicros: "50000000" });
  record("B: amend to v2 (92 x $50 USD)", Boolean(amend.ok), `state=${amend.stateAfter?.state} v${amend.stateAfter?.version}`, amend.txHash);

  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(keyB, { kind: "approve", actor: addr });
    record(`B: approve v2 (${role})`, Boolean(r.ok), `approvals=${r.stateAfter?.approvalCount}/3`, r.txHash);
  }
  for (const [role, addr] of [["buyer", BUYER], ["supplier", SUPPLIER], ["logistics", LOGISTICS]] as const) {
    const r = await action(keyB, { kind: "confirm-completion", actor: addr });
    record(`B: confirm completion (${role})`, Boolean(r.ok), `confirmations=${r.stateAfter?.completionConfirmations}/3`, r.txHash);
  }

  // ---- Final verification ---------------------------------------------------
  for (const [label, key] of [["A", keyA], ["B", keyB]] as const) {
    const view = await api<{ agreement?: Record<string, unknown> }>(`/api/agreements/${key}`);
    const ag = view.agreement as Record<string, any>;
    const v1 = ag.versions[0];
    const v2 = ag.versions[1];
    record(
      `verify ${label}: terms verified against on-chain commitments`,
      v1.termsProvenance === "verified-off-chain" && (!v2 || v2.termsProvenance === "verified-off-chain"),
      `v1=${v1.termsProvenance}${v2 ? ` v2=${v2.termsProvenance}` : ""}`,
    );
    record(
      `verify ${label}: state`,
      label === "A"
        ? ag.state === "Disputed" && v1.approvalCount === 3
        : ag.state === "Completed" && v2.approvalCount === 3 && v2.completionConfirmations.length === 3,
      `${label}=${ag.state} v${ag.currentVersion}`,
    );
  }

  console.log(`\n=== prep complete: Agreement A key ${keyA} · Agreement B key ${keyB} ===`);
  const out = {
    agreementA: { key: keyA, reference: "QC-DEMO-A2" },
    agreementB: { key: keyB, reference: "QC-DEMO-B2" },
    steps,
    finishedAt: new Date().toISOString(),
  };
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/demo-prep.json", JSON.stringify(out, null, 2) + "\n");
  console.log("written to frontend/artifacts/demo-prep.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
