import { NextResponse } from "next/server";
import { createPublicClient, http } from "viem";
import { chainConfig } from "@/lib/server/config";

export const dynamic = "force-dynamic";

/** Live network state: chain id, tip, registry code presence. */
export async function GET() {
  const cfg = await chainConfig();
  try {
    const pc = createPublicClient({ transport: http(cfg.evmRpcUrl) });
    const [chainId, blockNumber, code] = await Promise.all([
      pc.getChainId(),
      pc.getBlockNumber(),
      pc.getBytecode({ address: cfg.registryAddress }),
    ]);
    return NextResponse.json({
      reachable: true,
      chainId,
      chainName: cfg.chainName,
      latestBlock: blockNumber.toString(),
      registryDeployed: Boolean(code && code !== "0x"),
      registryAddress: cfg.registryAddress,
      verifierAddress: cfg.verifierAddress,
      explorerUrl: cfg.explorerUrl,
    });
  } catch (err) {
    return NextResponse.json(
      {
        reachable: false,
        chainId: cfg.evmChainId,
        chainName: cfg.chainName,
        registryAddress: cfg.registryAddress,
        verifierAddress: cfg.verifierAddress,
        explorerUrl: cfg.explorerUrl,
        error: err instanceof Error ? err.message : "network unreachable",
      },
      { status: 200 },
    );
  }
}
