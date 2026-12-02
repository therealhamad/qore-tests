/**
 * POC demo keystore (SERVER ONLY).
 *
 * The POC participants hold testnet keys recorded in
 * qore-tests/.participants.json (gitignored). This module lets the demo UI act
 * as a participant: it ML-DSA-signs the exact message bytes the contract
 * demands and sends the participant's EVM transaction.
 *
 * This is a POC stand-in for a real wallet/QoreSign integration: the keys are
 * throwaway testnet keys and the UI labels this mode accordingly. Secrets are
 * never sent to the browser — only role + address.
 */
import { readFile } from "node:fs/promises";
import { chainConfig } from "./config";
import type { Address } from "viem";

export interface DemoParticipant {
  role: string;
  evmAddress: string;
  qorAddress: string;
  publicKey: string;
  privateKey: string;
  pqcPublicKey: string;
  pqcSecretKey: string;
}

interface ParticipantFile {
  participants: DemoParticipant[];
}

let cache: ParticipantFile | null = null;

export async function loadParticipants(): Promise<DemoParticipant[]> {
  if (cache) return cache.participants;
  const cfg = await chainConfig();
  try {
    const raw = await readFile(cfg.participantsFile, "utf8");
    cache = JSON.parse(raw) as ParticipantFile;
    return cache.participants;
  } catch {
    return [];
  }
}

export async function participantByAddress(
  address: string,
): Promise<DemoParticipant | null> {
  const all = await loadParticipants();
  return (
    all.find((p) => p.evmAddress.toLowerCase() === address.toLowerCase()) ??
    null
  );
}

/** Public identity list for the UI — no secrets. */
export async function listIdentities(): Promise<
  { role: string; address: string; canSign: boolean }[]
> {
  const all = await loadParticipants();
  return all.map((p) => ({
    role: p.role,
    address: p.evmAddress as Address,
    canSign: Boolean(p.privateKey && p.pqcSecretKey),
  }));
}
