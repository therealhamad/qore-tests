/**
 * Direct contract reads against the deployed CoordinationRegistry + PqcVerifier.
 * Mirrors qore-tests/src/agreements/registry-client.ts — same ABI, same chain.
 */
import { createHash } from "node:crypto";
import { createPublicClient, http, parseAbi, type Address } from "viem";
import { chainConfig } from "./config";

export const REGISTRY_ABI = parseAbi([
  "function createAgreement(string agreementId, address[3] participants, bytes32 commitment) returns (uint256)",
  "function approve(uint256 agreementKey, uint32 version, bytes signature)",
  "function amendAgreement(uint256 agreementKey, bytes32 newCommitment) returns (uint32)",
  "function openDispute(uint256 agreementKey, string reason)",
  "function resolveDispute(uint256 agreementKey, bool resumeActive, bytes[3] signatures)",
  "function confirmCompletion(uint256 agreementKey, bytes signature)",
  "function getAgreement(uint256 agreementKey) view returns (string agreementId, address[] participants, uint32 currentVersion, uint8 state, uint64 createdAt, string disputeReason, bytes32 currentCommitment, uint32 approvalCount)",
  "function versionCommitment(uint256 agreementKey, uint32 version) view returns (bytes32)",
  "function approvalMessage(uint256 agreementKey, uint32 version, address participant) view returns (bytes)",
  "function resolutionMessage(uint256 agreementKey, address participant, bool resumeActive) view returns (bytes)",
  "function completionMessage(uint256 agreementKey, address participant) view returns (bytes)",
  "function disputeNonce(uint256 agreementKey) view returns (uint32)",
  "function completionConfirmations(uint256 agreementKey, uint32 version) view returns (uint32)",
  "function hasApproved(uint256 agreementKey, address participant, uint32 version) view returns (bool)",
  "function hasConfirmed(uint256 agreementKey, address participant, uint32 version) view returns (bool)",
  "function nextAgreementId() view returns (uint256)",
]);

export const VERIFIER_ABI = parseAbi([
  "function keyStatus(address who) view returns (bool registered, uint8 algo, bytes pub, bool proven)",
]);

function pubKeyFingerprint(pubHex: string): string {
  return createHash("sha256")
    .update(Buffer.from(pubHex.slice(2), "hex"))
    .digest("hex")
    .slice(0, 16);
}

export const REGISTRY_EVENTS_ABI = parseAbi([
  "event AgreementCreated(uint256 indexed agreementKey, string agreementId, bytes32 commitment, uint32 version, address[] participants)",
  "event ApprovalRecorded(uint256 indexed agreementKey, uint32 indexed version, address indexed participant, bytes32 commitment)",
  "event AgreementActivated(uint256 indexed agreementKey, uint32 version)",
  "event AgreementAmended(uint256 indexed agreementKey, uint32 fromVersion, uint32 toVersion, bytes32 newCommitment)",
  "event DisputeOpened(uint256 indexed agreementKey, uint32 disputeNonce, string reason)",
  "event DisputeResolved(uint256 indexed agreementKey, uint32 disputeNonce, bool resumedActive)",
  "event CompletionConfirmed(uint256 indexed agreementKey, uint32 indexed version, address indexed participant)",
  "event AgreementCompleted(uint256 indexed agreementKey, uint32 version)",
]);

export const STATE_NAMES = [
  "Draft",
  "PendingApprovals",
  "Active",
  "Disputed",
  "Completed",
] as const;

export interface RawAgreement {
  agreementId: string;
  participants: Address[];
  currentVersion: number;
  state: number;
  stateName: string;
  createdAtSec: bigint;
  disputeReason: string;
  currentCommitment: `0x${string}`;
  approvalCount: number;
}

let sharedClient: ReturnType<typeof createPublicClient> | null = null;
let sharedClientRpc = "";

export function publicClient() {
  // One shared client per RPC URL: viem's batch transport coalesces concurrent
  // requests through a single transport instance, so reads fired across the
  // workspace travel as batched JSON-RPC requests (the Diana RPC serialises
  // per-request at ~1.2s, so batching is the main latency lever).
  if (sharedClient == null || sharedClientRpc !== configCache.rpcUrl) {
    sharedClient = createPublicClient({
      transport: http(configCache.rpcUrl, {
        batch: { wait: 24, batchSize: 60 },
      }),
    });
    sharedClientRpc = configCache.rpcUrl;
  }
  return sharedClient;
}

// Small module-level cache so all reads in one request share config.
const configCache = { rpcUrl: "https://evm-testnet.qore.host" };
export async function initRpc(): Promise<void> {
  const cfg = await chainConfig();
  configCache.rpcUrl = cfg.evmRpcUrl;
}

export async function readAgreement(key: bigint): Promise<RawAgreement> {
  const pc = publicClient();
  const cfg = await chainConfig();
  const a = await pc.readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "getAgreement",
    args: [key],
  });
  return {
    agreementId: a[0],
    participants: a[1] as Address[],
    currentVersion: a[2],
    state: a[3],
    stateName: STATE_NAMES[a[3]] ?? `unknown(${a[3]})`,
    createdAtSec: a[4],
    disputeReason: a[5],
    currentCommitment: a[6],
    approvalCount: a[7],
  };
}

export async function versionCommitment(
  key: bigint,
  version: number,
): Promise<`0x${string}`> {
  const cfg = await chainConfig();
  return publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "versionCommitment",
    args: [key, version],
  });
}

export async function hasApproved(
  key: bigint,
  participant: Address,
  version: number,
): Promise<boolean> {
  const cfg = await chainConfig();
  return publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "hasApproved",
    args: [key, participant, version],
  });
}

export async function hasConfirmed(
  key: bigint,
  participant: Address,
  version: number,
): Promise<boolean> {
  const cfg = await chainConfig();
  return publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "hasConfirmed",
    args: [key, participant, version],
  });
}

export async function completionConfirmations(
  key: bigint,
  version: number,
): Promise<number> {
  const cfg = await chainConfig();
  const n = await publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "completionConfirmations",
    args: [key, version],
  });
  return Number(n);
}

export async function disputeNonce(key: bigint): Promise<number> {
  const cfg = await chainConfig();
  const n = await publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "disputeNonce",
    args: [key],
  });
  return Number(n);
}

/** Exact message bytes a participant must ML-DSA-sign — read from the contract. */
export async function approvalMessage(
  key: bigint,
  version: number,
  participant: Address,
): Promise<`0x${string}`> {
  const cfg = await chainConfig();
  return publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "approvalMessage",
    args: [key, version, participant],
  });
}

export async function completionMessage(
  key: bigint,
  participant: Address,
): Promise<`0x${string}`> {
  const cfg = await chainConfig();
  return publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "completionMessage",
    args: [key, participant],
  });
}

export async function resolutionMessage(
  key: bigint,
  participant: Address,
  resumeActive: boolean,
): Promise<`0x${string}`> {
  const cfg = await chainConfig();
  return publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "resolutionMessage",
    args: [key, participant, resumeActive],
  });
}

/** Read the total number of agreements ever created (next key). */
export async function nextAgreementId(): Promise<number> {
  const cfg = await chainConfig();
  const n = await publicClient().readContract({
    address: cfg.registryAddress,
    abi: REGISTRY_ABI,
    functionName: "nextAgreementId",
  });
  return Number(n);
}

export async function pqcKeyStatus(address: Address): Promise<{
  registered: boolean;
  possessionProven: boolean;
  algorithm: number | null;
  /** SHA-256 fingerprint (16 hex) of the ON-CHAIN registered public key. */
  onChainKeyFingerprint: string | null;
} | null> {
  const cfg = await chainConfig();
  try {
    const r = await publicClient().readContract({
      address: cfg.verifierAddress,
      abi: VERIFIER_ABI,
      functionName: "keyStatus",
      args: [address],
    });
    const pub = r[2] as `0x${string}`;
    return {
      registered: r[0],
      possessionProven: r[3],
      algorithm: Number(r[1]),
      onChainKeyFingerprint: pub && pub !== "0x" ? pubKeyFingerprint(pub) : null,
    };
  } catch {
    return null;
  }
}
