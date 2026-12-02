/**
 * Lifecycle event sources.
 *
 * The authoritative source is contract event logs (eth_getLogs, decoded with
 * the registry ABI). The Diana node prunes old block history, so for
 * agreements executed before the prune horizon the logs are no longer
 * retrievable; in that case the UI falls back to the recorded run artifact
 * (qore-tests/artifacts/e2e-scenario.json), which holds the REAL transaction
 * hashes of the executed scenario. Every event is labeled with its source so
 * the UI never presents an indexed record as a fresh on-chain read.
 */
import { decodeEventLog, type Address } from "viem";
import { readFile as readFileOf } from "node:fs/promises";
import { chainConfig } from "./config";
import { publicClient } from "./registry";
import { REGISTRY_EVENTS_ABI } from "./registry";
import { loadTxRefs, loadEventSourceHint, saveEventSourceHint } from "./store";
import type { LifecycleEvent, DataProvenance } from "../types";

interface RunStep {
  step: string;
  ok: boolean;
  detail: string;
  txHash?: string;
  gasUsed?: string;
}

interface RunRecord {
  agreementKey: string;
  agreementId: string;
  participants: string[];
  currentVersion: number;
  createdAt: string;
  steps: RunStep[];
  finishedAt?: string;
}

async function loadRunRecord(): Promise<RunRecord | null> {
  const cfg = await chainConfig();
  try {
    const raw = await readFileOf(cfg.runRecordFile, "utf8");
    return JSON.parse(raw) as RunRecord;
  } catch {
    return null;
  }
}

/** Try to fetch the agreement's events from node logs (chunked ranges). */
export async function fetchEventsFromLogs(
  agreementKey: bigint,
  participants: Address[],
  maxChunks = 4,
): Promise<{ events: LifecycleEvent[]; found: boolean }> {
  const cfg = await chainConfig();
  const pc = publicClient();
  const latest = await pc.getBlockNumber();
  const keyTopic = `0x${agreementKey.toString(16).padStart(64, "0")}`;
  const events: LifecycleEvent[] = [];
  let found = false;

  // The node caps getLogs ranges at 10 000 blocks; scan a bounded window back
  // from the tip. Old (pruned) agreements will simply not be found.
  for (let i = 0; i < maxChunks && !found; i++) {
    const to = latest - BigInt(i) * 9000n;
    const from = to - 9000n;
    let logs;
    try {
      logs = await pc.getLogs({
        address: cfg.registryAddress,
        fromBlock: from,
        toBlock: to,
      });
    } catch {
      continue;
    }
    for (const log of logs) {
      if (log.topics[1] !== keyTopic) continue;
      try {
        const decoded = decodeEventLog({
          abi: REGISTRY_EVENTS_ABI,
          data: log.data,
          topics: log.topics,
        });
        found = true;
        const block = await pc.getBlock({ blockNumber: log.blockNumber });
        events.push(
          logToEvent(decoded.eventName, decoded.args as Record<string, unknown>, {
            txHash: log.transactionHash ?? null,
            blockNumber: log.blockNumber.toString(),
            timestamp: new Date(Number(block.timestamp) * 1000).toISOString(),
            participants,
          }),
        );
      } catch {
        // not a registry event
      }
    }
  }
  events.sort((a, b) => (a.timestamp ?? "").localeCompare(b.timestamp ?? ""));
  return { events, found };
}

type EventArgs = Record<string, unknown>;

function roleOf(address: string | null, participants: Address[]): string | null {
  if (!address) return null;
  const idx = participants.findIndex(
    (p) => p.toLowerCase() === address.toLowerCase(),
  );
  return idx >= 0 ? ["buyer", "supplier", "logistics"][idx] ?? null : null;
}

function logToEvent(
  name: string,
  args: EventArgs,
  ctx: {
    txHash: string | null;
    blockNumber: string;
    timestamp: string;
    participants: Address[];
  },
): LifecycleEvent {
  const provenance: DataProvenance = "on-chain-log";
  const base = {
    txHash: ctx.txHash,
    timestamp: ctx.timestamp,
    provenance,
  };
  switch (name) {
    case "AgreementCreated":
      return {
        id: `log-created-${ctx.blockNumber}`,
        type: "created",
        label: "Agreement created",
        actor: ctx.participants[0] ?? null,
        actorRole: roleOf(ctx.participants[0] ?? null, ctx.participants),
        version: Number(args.version ?? 1),
        detail: null,
        ...base,
      };
    case "ApprovalRecorded":
      return {
        id: `log-approval-${ctx.txHash}`,
        type: "approval",
        label: "Version approved",
        actor: String(args.participant ?? ""),
        actorRole: roleOf(String(args.participant ?? ""), ctx.participants),
        version: Number(args.version ?? 0),
        detail: null,
        ...base,
      };
    case "AgreementActivated":
      return {
        id: `log-activated-${ctx.blockNumber}`,
        type: "activated",
        label: "Agreement activated",
        actor: null,
        actorRole: null,
        version: Number(args.version ?? 0),
        detail: "All participants approved",
        ...base,
      };
    case "DisputeOpened":
      return {
        id: `log-dispute-${ctx.blockNumber}`,
        type: "dispute-opened",
        label: "Dispute opened",
        actor: null,
        actorRole: null,
        version: null,
        detail: String(args.reason ?? ""),
        ...base,
      };
    case "DisputeResolved":
      return {
        id: `log-resolved-${ctx.blockNumber}`,
        type: "dispute-resolved",
        label: "Dispute resolved",
        actor: null,
        actorRole: null,
        version: null,
        detail:
          args.resumedActive === true
            ? "Resumed previous state"
            : "Renegotiation authorised",
        ...base,
      };
    case "AgreementAmended":
      return {
        id: `log-amended-${ctx.blockNumber}`,
        type: "amended",
        label: "Agreement amended",
        actor: null,
        actorRole: null,
        version: Number(args.toVersion ?? 0),
        detail: `Version ${args.fromVersion} → ${args.toVersion}`,
        ...base,
      };
    case "CompletionConfirmed":
      return {
        id: `log-completion-${ctx.txHash}`,
        type: "completion-confirmed",
        label: "Completion confirmed",
        actor: String(args.participant ?? ""),
        actorRole: roleOf(String(args.participant ?? ""), ctx.participants),
        version: Number(args.version ?? 0),
        detail: null,
        ...base,
      };
    case "AgreementCompleted":
      return {
        id: `log-completed-${ctx.blockNumber}`,
        type: "completed",
        label: "Agreement completed",
        actor: null,
        actorRole: null,
        version: Number(args.version ?? 0),
        detail: null,
        ...base,
      };
    default:
      throw new Error(`unknown event ${name}`);
  }
}

/**
 * Build lifecycle events from the recorded run artifact. These are the REAL
 * transaction hashes of the executed scenario, indexed at run time — clearly
 * distinguished from fresh on-chain log reads.
 */
export async function eventsFromRunRecord(
  agreementKey: bigint,
  participants: Address[],
): Promise<LifecycleEvent[]> {
  const rec = await loadRunRecord();
  if (!rec || BigInt(rec.agreementKey) !== agreementKey) return [];
  const provenance: DataProvenance = "indexed-run-record";
  const events: LifecycleEvent[] = [];
  const push = (e: Omit<LifecycleEvent, "id" | "provenance" | "timestamp">) =>
    events.push({ ...e, provenance, timestamp: null, id: `run-${events.length}` });

  for (const step of rec.steps) {
    if (!step.ok) continue;
    const s = step.step;
    const tx = step.txHash && step.txHash.startsWith("0x") ? step.txHash : null;
    if (s.startsWith("buyer creates agreement")) {
      push({
        type: "created",
        label: "Agreement created",
        actor: participants[0] ?? null,
        actorRole: "buyer",
        version: 1,
        txHash: tx,
        detail: `Agreement key ${rec.agreementKey}`,
      });
    } else if (s.startsWith("approve v1")) {
      const role = s.match(/\((\w+)\)$/)?.[1] ?? null;
      push({
        type: "approval",
        label: "Version 1 approved",
        actor: addressForRole(role, participants),
        actorRole: role,
        version: 1,
        txHash: tx,
        detail: null,
      });
    } else if (s === "agreement active") {
      push({
        type: "activated",
        label: "Agreement activated",
        actor: null,
        actorRole: null,
        version: 1,
        txHash: null,
        detail: "All participants approved version 1",
      });
    } else if (s.startsWith("logistics reports delivery")) {
      push({
        type: "dispute-opened",
        label: "Delivery reported — dispute opened",
        actor: addressForRole("logistics", participants),
        actorRole: "logistics",
        version: null,
        txHash: tx,
        detail: step.detail,
      });
    } else if (s.startsWith("agreement disputed")) {
      push({
        type: "dispute-opened",
        label: "Dispute recorded on-chain",
        actor: null,
        actorRole: null,
        version: null,
        txHash: null,
        detail: step.detail,
      });
    } else if (s.startsWith("unanimous resolution")) {
      push({
        type: "dispute-resolved",
        label: "Dispute resolved — renegotiation authorised",
        actor: participants[0] ?? null,
        actorRole: "buyer",
        version: null,
        txHash: tx,
        detail: "Unanimous ML-DSA resolution signatures verified on-chain",
      });
    } else if (s.startsWith("amend to v")) {
      push({
        type: "amended",
        label: "Agreement amended to version 2",
        actor: participants[0] ?? null,
        actorRole: "buyer",
        version: 2,
        txHash: tx,
        detail: step.detail,
      });
    } else if (s.startsWith("v1 approvals invalidated")) {
      push({
        type: "amended",
        label: "Version 2 requires fresh approvals",
        actor: null,
        actorRole: null,
        version: 2,
        txHash: null,
        detail: "Version 1 approvals do not carry over",
      });
    } else if (s.startsWith("approve v2")) {
      const role = s.match(/\((\w+)\)$/)?.[1] ?? null;
      push({
        type: "approval",
        label: "Version 2 approved",
        actor: addressForRole(role, participants),
        actorRole: role,
        version: 2,
        txHash: tx,
        detail: null,
      });
    } else if (s === "agreement active again") {
      push({
        type: "activated",
        label: "Agreement active on version 2",
        actor: null,
        actorRole: null,
        version: 2,
        txHash: null,
        detail: "All participants approved version 2",
      });
    } else if (s.startsWith("confirm completion")) {
      const role = s.match(/\((\w+)\)$/)?.[1] ?? null;
      push({
        type: "completion-confirmed",
        label: "Completion confirmed",
        actor: addressForRole(role, participants),
        actorRole: role,
        version: 2,
        txHash: tx,
        detail: null,
      });
    } else if (s === "agreement completed") {
      push({
        type: "completed",
        label: "Agreement completed",
        actor: null,
        actorRole: null,
        version: Number(rec.currentVersion),
        txHash: null,
        detail: "All participants confirmed completion",
      });
    }
  }
  return events;
}

function addressForRole(
  role: string | null,
  participants: Address[],
): string | null {
  const idx = ["buyer", "supplier", "logistics"].indexOf(role ?? "");
  return idx >= 0 ? (participants[idx] ?? null) : null;
}

/** Events for an agreement: node logs when retrievable, stored refs or the
 *  run record otherwise. Every event carries its provenance.
 *  A cached negative hint skips the log scan for pruned agreements. */
export async function lifecycleEvents(
  agreementKey: bigint,
  participants: Address[],
  opts: { maxChunks?: number } = {},
): Promise<{ events: LifecycleEvent[]; source: DataProvenance }> {
  const keyStr = agreementKey.toString();
  const hint = await loadEventSourceHint(keyStr);
  if (hint && hint !== "on-chain-log") {
    // Known-pruned (or never-logged) agreement: go straight to indexed records
    // and trust the previous scan's conclusion even when it found nothing.
    const fromRefs = hint === "application-record" ? await eventsFromTxRefs(agreementKey, participants) : [];
    if (fromRefs.length > 0) return { events: fromRefs, source: "application-record" };
    const fromRun = await eventsFromRunRecord(agreementKey, participants);
    return { events: fromRun, source: hint };
  }
  try {
    const fromLogs = await fetchEventsFromLogs(agreementKey, participants, opts.maxChunks ?? 4);
    if (fromLogs.found) {
      await saveEventSourceHint(keyStr, "on-chain-log");
      return { events: fromLogs.events, source: "on-chain-log" };
    }
  } catch {
    // fall through to stored references
  }
  const fromRefs = await eventsFromTxRefs(agreementKey, participants);
  if (fromRefs.length > 0) {
    await saveEventSourceHint(keyStr, "application-record");
    return { events: fromRefs, source: "application-record" };
  }
  const fromRun = await eventsFromRunRecord(agreementKey, participants);
  if (fromRun.length > 0) {
    await saveEventSourceHint(keyStr, "indexed-run-record");
    return { events: fromRun, source: "indexed-run-record" };
  }
  // Scan completed: nothing retrievable from logs or records. Remember so
  // later loads skip the multi-chunk scan.
  await saveEventSourceHint(keyStr, "indexed-run-record");
  return { events: [], source: "indexed-run-record" };
}

const KIND_EVENT: Record<string, LifecycleEvent["type"]> = {
  create: "created",
  approve: "approval",
  "open-dispute": "dispute-opened",
  "resolve-dispute": "dispute-resolved",
  amend: "amended",
  "confirm-completion": "completion-confirmed",
};

const KIND_LABEL: Record<string, string> = {
  create: "Agreement created",
  approve: "Version approved",
  "open-dispute": "Dispute opened",
  "resolve-dispute": "Dispute resolved",
  amend: "Agreement amended",
  "confirm-completion": "Completion confirmed",
};

/**
 * Synthesize lifecycle events from the transaction references this application
 * recorded when executing each action. These are real tx hashes of real
 * on-chain transactions, recorded at execution time — clearly distinguished
 * from fresh on-chain log reads.
 */
async function eventsFromTxRefs(
  agreementKey: bigint,
  participants: Address[],
): Promise<LifecycleEvent[]> {
  const refs = await loadTxRefs(agreementKey.toString());
  return refs.map((ref, i) => ({
    id: `ref-${i}-${ref.txHash.slice(0, 10)}`,
    type: KIND_EVENT[ref.kind] ?? "created",
    label: ref.label || KIND_LABEL[ref.kind] || ref.kind,
    actor: ref.actor,
    actorRole: roleOf(ref.actor, participants),
    timestamp: ref.recordedAt,
    version: null,
    txHash: ref.txHash,
    detail: null,
    provenance: "application-record" as const,
  }));
}
