/**
 * Presentation-layer types for the coordination workspace.
 *
 * These adapt the on-chain CoordinationRegistry data model (see
 * qore-tests/contracts/CoordinationRegistry.sol and
 * qore-tests/src/agreements/registry-client.ts) into shapes the UI can render.
 * Nothing here invents contract semantics: every field is either a direct
 * contract read, a decoded contract event, or an application-side record that
 * is explicitly marked as such (see `DataProvenance`).
 */

/** Where a piece of displayed data comes from. The UI surfaces this honestly. */
export type DataProvenance =
  /** Read directly from the deployed contract at render time. */
  | "on-chain"
  /** Decoded from contract event logs fetched from the node. */
  | "on-chain-log"
  /** From the recorded run artifact (real tx hashes of the executed scenario). */
  | "indexed-run-record"
  /** Recorded by this application when the action was executed. */
  | "application-record"
  /** Application-side terms record, verified against the on-chain commitment. */
  | "verified-off-chain"
  /** Application-side record that could NOT be verified against the chain. */
  | "unverified-off-chain";

export type AgreementStateName =
  | "Draft"
  | "PendingApprovals"
  | "Active"
  | "Disputed"
  | "Completed";

/** Role as stored by the POC keystore (config.ts ROLES). Rendered from data. */
export type ParticipantRole = string;

export interface ParticipantView {
  address: string;
  role: ParticipantRole;
  /** Provenance of the role label (roles are application-side labels). */
  roleProvenance: DataProvenance;
  /** Application-side display name (off-chain record), if known. */
  displayName: string | null;
  /** Has this participant approved the given version? */
  approvedCurrentVersion: boolean;
  /** Has this participant confirmed completion of the given version? */
  confirmedCurrentVersion: boolean;
  /** ML-DSA key registration status read from PqcVerifier.keyStatus. */
  pqc: {
    registered: boolean;
    possessionProven: boolean;
  } | null;
  /** True when this is the currently connected participant. */
  isConnected: boolean;
}

export interface ApprovalRecord {
  participant: string;
  approved: boolean;
  txHash: string | null;
  provenance: DataProvenance;
}

export interface AgreementVersionView {
  version: number;
  /** SHAKE-256 commitment stored on-chain for this version. */
  commitment: string;
  /** Application-side terms, only present when the commitment verifies. */
  terms: AgreementTermsView | null;
  termsProvenance: DataProvenance;
  approvals: ApprovalRecord[];
  /** Count of approvals the contract still counts for this version. */
  approvalCount: number;
  requiredApprovals: number;
  /** Participants who confirmed completion of THIS version. */
  completionConfirmations: string[];
  createdAt: string | null;
  creationTxHash: string | null;
  creationProvenance: DataProvenance;
  isCurrent: boolean;
  /** Application-side display names, when terms are verified. */
  displayNames?: Record<string, string>;
  /** Application-side role labels for the three canonical slots. */
  roleLabels?: [string, string, string];
  /** Application-side agreement title / reference, when terms are verified. */
  appTitle?: string;
  appReference?: string;
  appCategory?: string;
  appDescription?: string;
}

export interface AgreementTermsView {
  product: string;
  quantity: number;
  /** Smallest currency unit, e.g. USDC micro-units. */
  unitPriceMicros: string;
  currency: string;
  deliveryDeadline: string;
  conditions: string;
}

export type LifecycleEventType =
  | "created"
  | "approval"
  | "activated"
  | "dispute-opened"
  | "dispute-resolved"
  | "amended"
  | "completion-confirmed"
  | "completed";

export interface LifecycleEvent {
  id: string;
  type: LifecycleEventType;
  label: string;
  /** Actor address, where the event has one. */
  actor: string | null;
  actorRole: ParticipantRole | null;
  timestamp: string | null;
  version: number | null;
  txHash: string | null;
  /** Short human detail, e.g. dispute reason tag. */
  detail: string | null;
  provenance: DataProvenance;
}

export interface TransactionRef {
  label: string;
  txHash: string;
  provenance: DataProvenance;
  /** Block number when known. */
  blockNumber: string | null;
  /** Address of the participant whose action produced the transaction, when
   *  known from the event or the execution record. */
  actor: string | null;
}

export interface ParticipantAgreementRole {
  key: string;
  reference: string;
  title: string;
  state: AgreementStateName;
  version: number;
  role: string;
  approved: boolean;
  confirmed: boolean;
}

export interface ParticipantDirectoryEntry {
  address: string;
  keystoreRole: string;
  canSign: boolean;
  pqc: {
    registered: boolean;
    possessionProven: boolean;
    algorithm: number | null;
  } | null;
  pqcKeyFingerprint: string | null;
  /** On-chain registered key matches the keystore key (null when unverifiable). */
  keyMatch: boolean | null;
  agreements: ParticipantAgreementRole[];
  agreementCount: number;
}

export interface AgreementSummary {
  key: string;
  agreementId: string;
  reference: string | null;
  title: string;
  category: string | null;
  state: AgreementStateName;
  currentVersion: number;
  createdAt: string | null;
  participants: { address: string; role: string; displayName: string | null }[];
  /** Commercial value — only when terms verify against the on-chain commitment. */
  value: { amount: string; currency: string } | null;
  valueProvenance: DataProvenance;
  approvalCount: number;
  requiredApprovals: number;
  /** Viewer-specific flags (null when no participant is connected). */
  viewer: {
    isParticipant: boolean;
    approved: boolean;
    confirmed: boolean;
  } | null;
  dispute: {
    nonce: number;
    reason: string | null;
    /** Resolution event found for the current instance (on-chain). */
    resolved: boolean;
  } | null;
  lastActivity: { label: string; timestamp: string | null; provenance: DataProvenance } | null;
  /** Bounded recent events for activity feeds (provenance-labeled). */
  events: LifecycleEvent[];
}

export interface AgreementView {
  /** On-chain numeric key. */
  key: string;
  agreementId: string;
  /** External business reference (application-side, e.g. "QC-POC-001"). */
  reference: string | null;
  title: string;
  category: string | null;
  description: string | null;
  state: AgreementStateName;
  rawState: number;
  currentVersion: number;
  createdAt: string | null;
  disputeReason: string | null;
  disputeNonce: number;
  /** Dispute context: on-chain reason + application-side metadata. */
  dispute: {
    nonce: number;
    reason: string | null;
    /** True when the reason tag is currently stored on-chain. */
    reasonOnChain: boolean;
    category: string | null;
    evidenceNote: string | null;
    initiator: string | null;
    openedTxHash: string | null;
    hasStoredRecord: boolean;
  } | null;
  participants: ParticipantView[];
  versions: AgreementVersionView[];
  events: LifecycleEvent[];
  transactions: TransactionRef[];
  network: NetworkInfo;
  /** Provenance summary for the header. */
  dataNotes: string[];
}

export interface NetworkInfo {
  chainId: number;
  chainName: string;
  latestBlock: string | null;
  registryAddress: string;
  verifierAddress: string;
  /** Explorer base URL only when verified configuration provides one. */
  explorerUrl: string | null;
  reachable: boolean;
}

export interface IdentityOption {
  role: ParticipantRole;
  address: string;
  displayName: string | null;
  /** Whether the server holds the demo signing key for this identity. */
  canSign: boolean;
  /** Live PQC registration status (PqcVerifier.keyStatus). */
  pqc: { registered: boolean; possessionProven: boolean } | null;
}

/** A single step of the transaction action lifecycle, for the UI flow. */
export type ActionPhase =
  | "review"
  | "signing"
  | "pending"
  | "confirmed"
  | "error";

export interface ActionResult {
  ok: boolean;
  txHash?: string;
  /** For create: the new agreement's key, read back from the receipt. */
  agreementKey?: string;
  error?: string;
  /** Post-transaction state read-back. */
  stateAfter?: {
    state: AgreementStateName;
    version: number;
    approvalCount: number;
    completionConfirmations: number;
    /** The acting participant's own post-transaction status. */
    actorApproved: boolean;
    actorConfirmed: boolean;
  };
}
