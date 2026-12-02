/**
 * Unit tests for the workspace's pure logic: inbox derivation, inbox
 * filtering, completed-action history and agreement table search/filter/sort.
 * All inputs are synthetic AgreementSummary fixtures — no chain, no React.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgreementSummary } from "../src/lib/types";
import {
  deriveInboxActions,
  deriveCompletedActions,
  filterInbox,
  provenanceLabel,
} from "../src/lib/shared/inbox";
import {
  matchesFilters,
  statusMatches,
  sortAgreements,
  DEFAULT_FILTERS,
} from "../src/lib/shared/filters";

const BUYER = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const SUPPLIER = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const LOGISTICS = "0xcccccccccccccccccccccccccccccccccccccccc";

function summary(overrides: Partial<AgreementSummary> = {}): AgreementSummary {
  return {
    key: "9",
    agreementId: "QC-T-001",
    reference: "QC-T-001",
    title: "Test agreement",
    category: "Procurement",
    state: "PendingApprovals",
    currentVersion: 1,
    createdAt: "2026-12-01T10:00:00.000Z",
    participants: [
      { address: BUYER, role: "Buyer", displayName: "Buyer Org" },
      { address: SUPPLIER, role: "Supplier", displayName: null },
      { address: LOGISTICS, role: "Logistics provider", displayName: null },
    ],
    value: { amount: "5000000000", currency: "USDC" },
    valueProvenance: "verified-off-chain",
    approvalCount: 1,
    requiredApprovals: 3,
    viewer: { isParticipant: true, approved: false, confirmed: false },
    dispute: null,
    lastActivity: {
      label: "Version approved",
      timestamp: "2026-12-02T10:00:00.000Z",
      provenance: "on-chain-log",
    },
    events: [
      {
        id: "e1",
        type: "created",
        label: "Agreement created",
        actor: BUYER,
        actorRole: "Buyer",
        timestamp: "2026-12-01T10:00:00.000Z",
        version: 1,
        txHash: "0xtx1",
        detail: null,
        provenance: "application-record",
      },
      {
        id: "e2",
        type: "approval",
        label: "Version 1 approved",
        actor: BUYER,
        actorRole: "Buyer",
        timestamp: "2026-12-02T10:00:00.000Z",
        version: 1,
        txHash: "0xtx2",
        detail: null,
        provenance: "on-chain-log",
      },
    ],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Inbox derivation
// ---------------------------------------------------------------------------

test("awaiting approval appears for a non-approving participant", () => {
  const actions = deriveInboxActions([summary()], BUYER);
  assert.equal(actions.length, 1);
  assert.equal(actions[0].kind, "approve");
  assert.match(actions[0].actionLabel, /approve version 1/);
  assert.deepEqual(actions[0].progress, { done: 1, total: 3 });
});

test("no approval action once the participant has approved", () => {
  const s = summary({ viewer: { isParticipant: true, approved: true, confirmed: false } });
  assert.equal(deriveInboxActions([s], BUYER).length, 0);
});

test("amendment approval is a distinct action with carry-over warning", () => {
  const s = summary({ currentVersion: 2, state: "PendingApprovals" });
  const actions = deriveInboxActions([s], SUPPLIER);
  assert.equal(actions[0].kind, "approve-amendment");
  assert.match(actions[0].detail, /do not carry over/);
});

test("open unresolved dispute appears; resolved dispute becomes amendment task", () => {
  const open = summary({ state: "Disputed", dispute: { nonce: 1, reason: "shortfall", resolved: false } });
  const actions1 = deriveInboxActions([open], BUYER);
  assert.equal(actions1[0].kind, "resolve-dispute");
  assert.match(actions1[0].detail, /shortfall/);

  const resolved = summary({ state: "Disputed", dispute: { nonce: 1, reason: "shortfall", resolved: true } });
  const actions2 = deriveInboxActions([resolved], BUYER);
  assert.equal(actions2[0].kind, "dispute");
  assert.match(actions2[0].detail, /stays disputed/i);
});

test("completion confirmation appears only when Active and unconfirmed", () => {
  const active = summary({ state: "Active", viewer: { isParticipant: true, approved: true, confirmed: false } });
  const actions = deriveInboxActions([active], BUYER);
  assert.equal(actions[0].kind, "confirm-completion");

  const confirmed = summary({ state: "Active", viewer: { isParticipant: true, approved: true, confirmed: true } });
  assert.equal(deriveInboxActions([confirmed], BUYER).length, 0);
});

test("non-participants get no actions; disconnected gets none", () => {
  const s = summary({ viewer: { isParticipant: false, approved: false, confirmed: false } });
  assert.equal(deriveInboxActions([s], "0xdddddddddddddddddddddddddddddddddddddddd").length, 0);
  assert.equal(deriveInboxActions([summary()], null).length, 0);
});

test("completed-action history is derived from the participant's own events with provenance", () => {
  const history = deriveCompletedActions([summary()], BUYER);
  assert.equal(history.length, 2);
  assert.equal(history[0].kindLabel, "Approved");
  assert.equal(history[0].provenance, "on-chain event");
  assert.equal(history[1].kindLabel, "Created agreement");
  assert.equal(history[1].provenance, "recorded at execution");
  // Other participants' events are not included
  assert.equal(deriveCompletedActions([summary()], SUPPLIER).length, 0);
});

test("inbox category tabs filter correctly", () => {
  const approval = summary();
  const dispute = summary({
    key: "10",
    state: "Disputed",
    dispute: { nonce: 1, reason: "x", resolved: false },
  });
  const completion = summary({
    key: "11",
    state: "Active",
    viewer: { isParticipant: true, approved: true, confirmed: false },
  });
  const actions = deriveInboxActions([approval, dispute, completion], BUYER);
  const completed = deriveCompletedActions([approval], BUYER);

  assert.equal(filterInbox(actions, completed, "all").actions.length, 3);
  assert.equal(filterInbox(actions, completed, "approvals").actions.length, 1);
  assert.equal(filterInbox(actions, completed, "disputes").actions.length, 1);
  assert.equal(filterInbox(actions, completed, "completions").actions.length, 1);
  assert.equal(filterInbox(actions, completed, "completed").completed.length, 2);
  assert.equal(filterInbox(actions, completed, "completed").actions.length, 0);
});

test("provenance labels distinguish live reads from indexed records", () => {
  assert.equal(provenanceLabel("on-chain-log"), "on-chain event");
  assert.equal(provenanceLabel("indexed-run-record"), "indexed run record");
  assert.equal(provenanceLabel("application-record"), "recorded at execution");
});

// ---------------------------------------------------------------------------
// Table search / filter / sort
// ---------------------------------------------------------------------------

function fixtureSet(): AgreementSummary[] {
  return [
    summary({ key: "1" }),
    summary({
      key: "2",
      reference: "QC-T-002",
      title: "Another deal",
      state: "Active",
      createdAt: "2026-12-03T10:00:00.000Z",
      value: null,
      valueProvenance: "unverified-off-chain",
      participants: [
        { address: BUYER, role: "Project owner", displayName: "Northwind Ltd." },
        { address: SUPPLIER, role: "Contractor", displayName: null },
        { address: LOGISTICS, role: "Inspector", displayName: null },
      ],
      lastActivity: { label: "Completion confirmed", timestamp: "2026-12-04T10:00:00.000Z", provenance: "application-record" },
    }),
    summary({
      key: "3",
      reference: "QC-T-003",
      title: "Beta contract",
      state: "Disputed",
      createdAt: "2026-11-30T10:00:00.000Z",
      participants: [
        { address: BUYER, role: "Importer", displayName: "Portside GmbH" },
        { address: SUPPLIER, role: "Exporter", displayName: null },
        { address: LOGISTICS, role: "Freight forwarder", displayName: null },
      ],
      lastActivity: null,
    }),
  ];
}

test("search matches reference, title and participant names", () => {
  const list = fixtureSet();
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, query: "qc-t-002" }).length, 1);
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, query: "another deal" }).length, 1);
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, query: "buyer org" }).length, 1);
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, query: "nonexistent" }).length, 0);
});

test("status filter maps to the contract's actual states", () => {
  const list = fixtureSet();
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, status: "pending" }).length, 1);
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, status: "active" }).length, 1);
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, status: "disputed" }).length, 1);
  assert.equal(matchesFilters(list, { ...DEFAULT_FILTERS, status: "completed" }).length, 0);
  assert.ok(statusMatches(summary({ state: "Draft" }), "pending"));
});

test("participant filter matches by address", () => {
  const list = fixtureSet();
  assert.equal(
    matchesFilters(list, { ...DEFAULT_FILTERS, participant: SUPPLIER }).length,
    3,
  );
});

test("sorting: updated, created, title and status", () => {
  const list = fixtureSet();
  const byUpdated = sortAgreements(list, "updated").map((a) => a.key);
  assert.deepEqual(byUpdated, ["2", "1", "3"]); // 3 has no activity timestamp → last
  const byCreated = sortAgreements(list, "created").map((a) => a.key);
  assert.deepEqual(byCreated, ["2", "1", "3"]);
  const byTitle = sortAgreements(list, "title").map((a) => a.title);
  assert.deepEqual(byTitle, ["Another deal", "Beta contract", "Test agreement"]);
  const byStatus = sortAgreements(list, "status").map((a) => a.state);
  assert.deepEqual(byStatus, ["Disputed", "PendingApprovals", "Active"]);
});
