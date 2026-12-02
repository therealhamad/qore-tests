/**
 * Server-side chain configuration.
 *
 * Defaults come from the existing POC deployment record
 * (backend/artifacts/deployment.json). Everything is overridable by env so
 * a redeployment does not require a code change.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";

export interface ChainConfig {
  chainName: string;
  evmChainId: number;
  evmRpcUrl: string;
  rpcUrl: string;
  restUrl: string;
  registryAddress: `0x${string}`;
  verifierAddress: `0x${string}`;
  /** Explorer base URL — left null unless a verified explorer exists. */
  explorerUrl: string | null;
  /** Path to the POC keystore (demo testnet keys, server-side only). */
  participantsFile: string;
  /** Path to the recorded run artifact (real tx hashes of the demo scenario). */
  runRecordFile: string;
}

const POC_DIR = path.resolve(process.cwd(), "..", "backend");

async function readDeployment(): Promise<{
  contracts: Record<string, { address: string }>;
} | null> {
  try {
    const raw = await readFile(
      path.join(POC_DIR, "artifacts", "deployment.json"),
      "utf8",
    );
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function chainConfig(): Promise<ChainConfig> {
  const dep = await readDeployment();
  const registry =
    (process.env.REGISTRY_ADDRESS as `0x${string}` | undefined) ??
    (dep?.contracts?.CoordinationRegistry?.address as `0x${string}` | undefined) ??
    "0xee05242670b98dee471e67e7b228e33b472eba5f";
  const verifier =
    (process.env.VERIFIER_ADDRESS as `0x${string}` | undefined) ??
    (dep?.contracts?.PqcVerifier?.address as `0x${string}` | undefined) ??
    "0x074d47be5a5922d2c20b551c1512bf5ecbfc1a0a";
  return {
    chainName: "qorechain-diana",
    evmChainId: 9800,
    evmRpcUrl:
      process.env.QORE_EVM_RPC_URL ?? "https://evm-testnet.qore.host",
    rpcUrl: process.env.QORE_RPC_URL ?? "https://rpc-testnet.qore.host",
    restUrl: process.env.QORE_REST_URL ?? "https://api-testnet.qore.host",
    registryAddress: registry,
    verifierAddress: verifier,
    explorerUrl: process.env.EXPLORER_URL ?? null,
    participantsFile:
      process.env.PARTICIPANTS_FILE ?? path.join(POC_DIR, ".participants.json"),
    runRecordFile:
      process.env.RUN_RECORD_FILE ??
      path.join(POC_DIR, "artifacts", "e2e-scenario.json"),
  };
}
