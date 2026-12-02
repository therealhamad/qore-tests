"use client";

/** Client access to the app's own API routes. */

import type {
  AgreementView,
  ActionResult,
  IdentityOption,
  AgreementSummary,
  ParticipantDirectoryEntry,
} from "../types";

export interface NetworkState {
  reachable: boolean;
  chainId: number;
  chainName: string;
  nativeChainId?: string;
  latestBlock: string | null;
  registryDeployed: boolean;
  verifierDeployed?: boolean | null;
  registryCodeHash?: string | null;
  precompiles?: {
    pqcVerify: { address: string; referencedByVerifierCode: boolean };
    pqcKeyStatus: { address: string; referencedByVerifierCode: boolean };
  } | null;
  endpoints?: { rest: string; rpc: string; evmRpc: string };
  environment?: string;
  checkedAt?: string;
  registryAddress: string;
  verifierAddress: string;
  explorerUrl: string | null;
  error?: string;
}

export async function fetchNetwork(): Promise<NetworkState> {
  const res = await fetch("/api/network", { cache: "no-store" });
  if (!res.ok) throw new Error(`network status failed (${res.status})`);
  return res.json();
}

export type { IdentityOption };

export async function fetchIdentities(): Promise<IdentityOption[]> {
  const res = await fetch("/api/identities", { cache: "no-store" });
  if (!res.ok) throw new Error(`identities failed (${res.status})`);
  const body = (await res.json()) as { identities: IdentityOption[] };
  return body.identities;
}

export async function fetchAgreementSummaries(
  participant: string | null,
): Promise<AgreementSummary[]> {
  const url = participant
    ? `/api/agreements?participant=${encodeURIComponent(participant)}`
    : `/api/agreements`;
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as { agreements?: AgreementSummary[]; error?: string };
  if (!res.ok || !body.agreements) {
    throw new Error(body.error ?? `agreement list failed (${res.status})`);
  }
  return body.agreements;
}

export async function fetchParticipantsDirectory(): Promise<ParticipantDirectoryEntry[]> {
  const res = await fetch("/api/participants", { cache: "no-store" });
  const body = (await res.json()) as { participants?: ParticipantDirectoryEntry[]; error?: string };
  if (!res.ok || !body.participants) {
    throw new Error(body.error ?? `participant directory failed (${res.status})`);
  }
  return body.participants;
}

export async function fetchAgreement(
  key: string,
  connectedAddress: string | null,
): Promise<AgreementView> {
  const url = connectedAddress
    ? `/api/agreements/${key}?connected=${encodeURIComponent(connectedAddress)}`
    : `/api/agreements/${key}`;
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as { agreement?: AgreementView; error?: string };
  if (!res.ok || !body.agreement) {
    throw new Error(body.error ?? `agreement read failed (${res.status})`);
  }
  return body.agreement;
}

export interface CreateAgreementPayload {
  actor: string;
  title: string;
  reference: string;
  category: string;
  description: string;
  participants: { address: string; role: string; displayName?: string }[];
  terms: {
    product: string;
    quantity: number;
    unitPrice: string;
    currency: string;
    deliveryDeadline: string;
    conditions: string;
  };
}

export async function createAgreement(
  payload: CreateAgreementPayload,
): Promise<ActionResult> {
  const res = await fetch("/api/agreements", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as ActionResult;
}

export async function fetchWindow(address: string): Promise<WindowStatus> {
  const res = await fetch(`/api/windows?address=${encodeURIComponent(address)}`, {
    cache: "no-store",
  });
  const body = (await res.json()) as WindowStatus & { error?: string };
  if (!res.ok) throw new Error(body.error ?? "window query failed");
  return body;
}

export async function openWindow(actor: string): Promise<{
  ok: boolean;
  openTxHash?: string;
  window?: WindowStatus;
  error?: string;
}> {
  const res = await fetch("/api/windows", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ actor }),
  });
  return res.json();
}

export async function postAction(
  key: string,
  req: {
    kind: string;
    actor: string;
    reason?: string;
    category?: string;
    evidenceNote?: string;
    resumeActive?: boolean;
    newQuantity?: number;
    newUnitPriceMicros?: string;
  },
): Promise<ActionResult> {
  const res = await fetch(`/api/agreements/${key}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
  });
  const body = (await res.json()) as ActionResult & { error?: string };
  return body;
}

export interface WindowStatus {
  address?: string;
  found: boolean;
  live: boolean;
  openedHeight?: string | null;
  expiryHeight: string;
  remainingBlocks?: string | null;
  maxTxs: string;
  usedTxs?: string | null;
  remainingTxs?: string | null;
  maxValueUqor: string;
  usedValueUqor?: string | null;
  remainingValueUqor?: string | null;
  allowedTargets: string[];
  nativeOnly?: boolean;
  error?: string;
}
