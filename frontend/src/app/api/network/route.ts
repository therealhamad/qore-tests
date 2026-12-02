import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { createPublicClient, http } from "viem";
import { chainConfig } from "@/lib/server/config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Precompile addresses active on Diana (see backend/src/qorechain/config.ts). */
const PQC_VERIFY_PRECOMPILE = "0x0000000000000000000000000000000000000a01";
const PQC_KEY_STATUS_PRECOMPILE = "0x0000000000000000000000000000000000000a02";

function hostname(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Live network status + configuration visibility.
 *
 * Every status field comes from a real RPC response or a real bytecode check —
 * nothing is hardcoded healthy. The precompile check searches the DEPLOYED
 * verifier bytecode for the precompile address constants: if the verifier's
 * code references pqcVerify/pqcKeyStatus, those precompiles are in use on this
 * chain. That is a real observation, not an assumption.
 */
export async function GET() {
  const cfg = await chainConfig();
  const checkedAt = new Date().toISOString();
  const base = {
    chainName: cfg.chainName,
    nativeChainId: cfg.chainName,
    evmChainId: cfg.evmChainId,
    endpoints: {
      rest: hostname(cfg.restUrl),
      rpc: hostname(cfg.rpcUrl),
      evmRpc: hostname(cfg.evmRpcUrl),
    },
    registryAddress: cfg.registryAddress,
    verifierAddress: cfg.verifierAddress,
    explorerUrl: cfg.explorerUrl,
    environment: process.env.NODE_ENV,
    checkedAt,
  };

  try {
    const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });
    const [chainId, blockNumber, registryCode, verifierCode] = await Promise.all([
      pc.getChainId(),
      pc.getBlockNumber(),
      pc.getBytecode({ address: cfg.registryAddress }),
      pc.getBytecode({ address: cfg.verifierAddress }),
    ]);

    const codeHex = (verifierCode ?? "").toLowerCase();
    const precompiles = {
      pqcVerify: {
        address: PQC_VERIFY_PRECOMPILE,
        referencedByVerifierCode: codeHex.includes(PQC_VERIFY_PRECOMPILE.slice(2)),
      },
      pqcKeyStatus: {
        address: PQC_KEY_STATUS_PRECOMPILE,
        referencedByVerifierCode: codeHex.includes(PQC_KEY_STATUS_PRECOMPILE.slice(2)),
      },
    };

    return NextResponse.json({
      ...base,
      reachable: true,
      chainId,
      latestBlock: blockNumber.toString(),
      registryDeployed: Boolean(registryCode && registryCode !== "0x"),
      verifierDeployed: Boolean(verifierCode && verifierCode !== "0x"),
      registryCodeHash: registryCode
        ? `sha256:${createHash("sha256").update(Buffer.from(registryCode.slice(2), "hex")).digest("hex").slice(0, 16)}`
        : null,
      precompiles,
    });
  } catch (err) {
    return NextResponse.json({
      ...base,
      reachable: false,
      chainId: cfg.evmChainId,
      latestBlock: null,
      registryDeployed: null,
      verifierDeployed: null,
      registryCodeHash: null,
      precompiles: null,
      error: err instanceof Error ? err.message : "network unreachable",
    });
  }
}
