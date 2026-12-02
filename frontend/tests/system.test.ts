/**
 * Phase 3B tests: activity provenance + filtering, network status
 * classification, PQC presentation states, authorization-window states and
 * settings persistence. All pure logic — no chain, no React.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgreementSummary } from "../src/lib/types";
import {
  collectActivity,
  filterActivity,
  provenanceTier,
  type ActivityItem,
} from "../src/lib/shared/activity";
import {
  classifyNetwork,
  pqcState,
  windowState,
  securityChecks,
} from "../src/lib/shared/security";
import {
  loadPreferences,
  savePreferences,
  DEFAULT_PREFERENCES,
} from "../src/lib/client/preferences";

// ---------------------------------------------------------------------------
// Activity
// ---------------------------------------------------------------------------

function agreement(key: string, events: AgreementSummary["events"]): AgreementSummary {
  return {
    key,
    agreementId: `QC-A-${key}`,
    reference: `QC-A-${key}`,
    title: `Agreement ${key}`,
    category: null,
    state: "Active",
    currentVersion: 1,
    createdAt: "2026-12-01T10:00:00.000Z",
    participants: [],
    value: null,
    valueProvenance: "unverified-off-chain",
    approvalCount: 0,
    requiredApprovals: 3,
    viewer: null,
    dispute: null,
    lastActivity: null,
    events,
  };
}

const ev = (
  id: string,
  type: string,
  label: string,
  provenance: string,
  timestamp: string | null,
  actor = "0xaaa",
): AgreementSummary["events"][number] => ({
  id,
  type: type as never,
  label,
  actor,
  actorRole: "Buyer",
  timestamp,
  version: 1,
  txHash: `0x${id}`,
  detail: null,
  provenance: provenance as never,
});

test("activity merges events across agreements, newest first, undated last", () => {
  const items = collectActivity([
    agreement("1", [
      ev("a", "created", "Created", "application-record", null),
      ev("b", "approval", "Approved", "on-chain-log", "2026-12-02T10:00:00.000Z"),
    ]),
    agreement("2", [
      ev("c", "dispute-opened", "Dispute", "on-chain-log", "2026-12-01T09:00:00.000Z"),
    ]),
  ]);
  assert.deepEqual(
    items.map((i) => i.id),
    ["1-b", "2-c", "1-a"], // newest timestamp first, undated record last
  );
});

test("activity carries provenance through with honest tier labels", () => {
  const items = collectActivity([agreement("1", [ev("a", "created", "Created", "indexed-run-record", null)])]);
  assert.equal(items[0].provenance, "indexed-run-record");
  assert.equal(provenanceTier("indexed-run-record"), "Indexed run record");
  assert.equal(provenanceTier("application-record"), "Recorded at execution");
  assert.equal(provenanceTier("on-chain-log"), "On-chain event");
  assert.equal(provenanceTier("unknown-thing"), "unknown-thing");
});

test("activity filters by category, participant and search", () => {
  const items: ActivityItem[] = [
    { ...toItem("1", "created", "Created", "application-record"), agreementReference: "QC-A-1", agreementTitle: "Alpha", actor: "0xAAA", txHash: "0xtx1" },
    { ...toItem("2", "approval", "Approved", "on-chain-log"), agreementReference: "QC-A-2", agreementTitle: "Beta", actor: "0xBBB", txHash: "0xtx2" },
    { ...toItem("3", "dispute-opened", "Dispute", "on-chain-log"), agreementReference: "QC-A-3", agreementTitle: "Gamma", actor: "0xAAA", txHash: "0xtx3" },
  ];
  assert.equal(filterActivity(items, { category: "all", query: "" }).length, 3);
  assert.equal(filterActivity(items, { category: "creation", query: "" }).length, 1);
  assert.equal(filterActivity(items, { category: "approvals", query: "" }).length, 1);
  assert.equal(filterActivity(items, { category: "disputes", query: "" }).length, 1);
  assert.equal(filterActivity(items, { category: "amendments", query: "" }).length, 0);
  assert.equal(filterActivity(items, { category: "all", query: "beta" }).length, 1);
  assert.equal(filterActivity(items, { category: "all", query: "0xtx3" }).length, 1);
  assert.equal(
    filterActivity(items, { category: "all", query: "", participant: "0xaaa" }).length,
    2,
  );
  assert.equal(
    filterActivity(items, { category: "disputes", query: "", participant: "0xbbb" }).length,
    0,
  );
});

function toItem(id: string, type: string, label: string, provenance: string): ActivityItem {
  return {
    id,
    agreementKey: "1",
    agreementReference: "QC-A-1",
    agreementTitle: "Agreement",
    type: type as never,
    label,
    actor: null,
    actorRole: null,
    timestamp: "2026-12-02T10:00:00.000Z",
    version: 1,
    txHash: null,
    detail: null,
    provenance,
  };
}

// ---------------------------------------------------------------------------
// Network classification
// ---------------------------------------------------------------------------

test("network classification: connected, degraded, disconnected, unable to verify", () => {
  assert.equal(classifyNetwork({ reachable: true, registryDeployed: true, verifierDeployed: true }).state, "pass");
  assert.equal(classifyNetwork({ reachable: true, registryDeployed: true, verifierDeployed: false }).state, "warn");
  assert.equal(classifyNetwork({ reachable: true, registryDeployed: null, verifierDeployed: null }).state, "unknown");
  assert.equal(classifyNetwork({ reachable: false, registryDeployed: null, verifierDeployed: null }).state, "fail");
  assert.equal(classifyNetwork(null).state, "unknown");
  const degraded = classifyNetwork({ reachable: true, registryDeployed: true, verifierDeployed: false });
  assert.match(degraded.label, /Degraded/);
  const disconnected = classifyNetwork({ reachable: false, registryDeployed: null, verifierDeployed: null });
  assert.match(disconnected.label, /Disconnected/);
});

// ---------------------------------------------------------------------------
// PQC presentation
// ---------------------------------------------------------------------------

test("PQC state presentation never fakes a pass", () => {
  assert.equal(pqcState({ registered: true, possessionProven: true }).state, "pass");
  assert.equal(pqcState({ registered: true, possessionProven: false }).state, "warn");
  assert.equal(pqcState({ registered: false, possessionProven: false }).state, "fail");
  assert.equal(pqcState(null).state, "unknown");
  assert.equal(pqcState(null).label, "Not checked");
});

// ---------------------------------------------------------------------------
// Authorization window states
// ---------------------------------------------------------------------------

test("window states: live, expired, none, unchecked", () => {
  assert.equal(windowState({ found: true, live: true }).state, "pass");
  assert.equal(windowState({ found: true, live: false }).state, "warn");
  assert.equal(windowState({ found: false, live: false }).state, "warn");
  assert.equal(windowState(null).state, "unknown");
  assert.match(windowState({ found: true, live: false }).label, /Expired/);
});

test("security summary reflects real checks and marks unchecked as unknown", () => {
  const full = securityChecks({
    network: { reachable: true, registryDeployed: true, verifierDeployed: true },
    precompiles: {
      pqcVerify: { referencedByVerifierCode: true },
      pqcKeyStatus: { referencedByVerifierCode: true },
    },
    participants: [
      { keyMatch: true, pqc: { registered: true, possessionProven: true } },
      { keyMatch: true, pqc: { registered: true, possessionProven: true } },
      { keyMatch: true, pqc: { registered: true, possessionProven: true } },
    ],
    window: { found: true, live: true },
    checkedParticipant: true,
  });
  assert.ok(full.every((c) => c.state === "pass"));

  const unchecked = securityChecks({
    network: null,
    precompiles: null,
    participants: null,
    window: null,
    checkedParticipant: false,
  });
  assert.ok(unchecked.every((c) => c.state === "unknown"));

  const mismatch = securityChecks({
    network: { reachable: true, registryDeployed: true, verifierDeployed: true },
    precompiles: {
      pqcVerify: { referencedByVerifierCode: true },
      pqcKeyStatus: { referencedByVerifierCode: false },
    },
    participants: [{ keyMatch: false, pqc: { registered: true, possessionProven: true } }],
    window: { found: true, live: true },
    checkedParticipant: true,
  });
  assert.equal(mismatch.find((c) => c.key === "precompiles")?.state, "fail");
  assert.equal(mismatch.find((c) => c.key === "keymatch")?.state, "fail");
});

// ---------------------------------------------------------------------------
// Settings persistence
// ---------------------------------------------------------------------------

before(() => {
  // isolated storage for preference tests
  (globalThis as unknown as { __testStore: Map<string, string> }).__testStore = new Map();
});

function fakeStorage(): Storage {
  const map = (globalThis as unknown as { __testStore: Map<string, string> }).__testStore;
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

test("preferences round-trip and reject invalid values", () => {
  const store = fakeStorage();
  const prefs = {
    ...DEFAULT_PREFERENCES,
    displayName: "Procurement desk",
    defaultLanding: "agreements" as const,
    defaultSort: "title" as const,
    autoRefresh: false,
    density: "compact" as const,
  };
  savePreferences(store, prefs);
  const loaded = loadPreferences(store);
  assert.equal(loaded.displayName, "Procurement desk");
  assert.equal(loaded.defaultLanding, "agreements");
  assert.equal(loaded.defaultSort, "title");
  assert.equal(loaded.autoRefresh, false);
  assert.equal(loaded.density, "compact");

  // Corrupt storage → defaults, never a crash
  store.setItem("qore-workspace-preferences", "{not json");
  assert.deepEqual(loadPreferences(store), DEFAULT_PREFERENCES);

  // Invalid enum values fall back
  savePreferences(store, { ...DEFAULT_PREFERENCES, defaultLanding: "network" as never });
  assert.equal(loadPreferences(store).defaultLanding, "overview");

  // Null storage → defaults
  assert.deepEqual(loadPreferences(null), DEFAULT_PREFERENCES);
  assert.doesNotThrow(() => savePreferences(null, DEFAULT_PREFERENCES));
});
