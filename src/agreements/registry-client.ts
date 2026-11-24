/**
 * Typed viem client for the deployed CoordinationRegistry + PqcVerifier.
 * Used by the E2E demo, integration tests and reporting scripts.
 */
import { createWalletClient, http, createPublicClient, parseAbi, type Address, type Hash } from "viem";
import { DIANA } from "../qorechain/config.js";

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
  "event AgreementCreated(uint256 indexed agreementKey, string agreementId, bytes32 commitment, uint32 version, address[] participants)",
  "event ApprovalRecorded(uint256 indexed agreementKey, uint32 indexed version, address indexed participant, bytes32 commitment)",
  "event AgreementActivated(uint256 indexed agreementKey, uint32 version)",
  "event AgreementAmended(uint256 indexed agreementKey, uint32 fromVersion, uint32 toVersion, bytes32 newCommitment)",
  "event DisputeOpened(uint256 indexed agreementKey, uint32 disputeNonce, string reason)",
  "event DisputeResolved(uint256 indexed agreementKey, uint32 disputeNonce, bool resumedActive)",
  "event CompletionConfirmed(uint256 indexed agreementKey, uint32 indexed version, address indexed participant)",
  "event AgreementCompleted(uint256 indexed agreementKey, uint32 version)",
]);

export const VERIFIER_ABI = parseAbi([
  "function verifyFor(address who, bytes signature, bytes message) view returns (bool)",
  "function verifyWithKey(bytes pubkey, bytes signature, bytes message) view returns (bool)",
  "function keyStatus(address who) view returns (bool registered, uint8 algo, bytes pub, bool proven)",
]);

export function dianaChain() {
  return {
    id: DIANA.evmChainId,
    name: "qorechain-diana",
    nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
    rpcUrls: { default: { http: [DIANA.evmRpc] } },
  } as const;
}

export function publicClient() {
  return createPublicClient({ chain: dianaChain(), transport: http(DIANA.evmRpc) });
}

export function walletFor(address: string, privateKey?: string) {
  return createWalletClient({
    account: privateKey ? (address as Address) : (address as Address),
    chain: dianaChain(),
    transport: http(DIANA.evmRpc),
  });
}

export interface AgreementState {
  agreementId: string;
  participants: Address[];
  currentVersion: number;
  state: number;
  stateName: string;
  createdAt: bigint;
  disputeReason: string;
  currentCommitment: Hash;
  approvalCount: number;
}

export const STATE_NAMES = ["Draft", "PendingApprovals", "Active", "Disputed", "Completed"];

export async function readAgreement(
  registry: Address,
  agreementKey: bigint,
): Promise<AgreementState> {
  const pc = publicClient();
  const a = await pc.readContract({
    address: registry,
    abi: REGISTRY_ABI,
    functionName: "getAgreement",
    args: [agreementKey],
  });
  return {
    agreementId: a[0],
    participants: a[1] as Address[],
    currentVersion: a[2],
    state: a[3],
    stateName: STATE_NAMES[a[3]] ?? `unknown(${a[3]})`,
    createdAt: a[4],
    disputeReason: a[5],
    currentCommitment: a[6],
    approvalCount: a[7],
  };
}
