/**
 * Phase G/H deployment — PqcVerifier, CoordinationRegistry, WindowTarget on
 * Diana (EVM chain 9800).
 *
 * The deployer is the buyer participant (funded testnet account). The chain
 * gates the EVM lane behind an authorization window opened by a hybrid-signed
 * native MsgOpenEVMWindow, and a window with `allowedTargets` refuses contract
 * creation — so the deployer first opens a BOUNDED but unrestricted window
 * (600 blocks / 8 txs / spend cap sized from the node's gas price), deploys
 * the three contracts through it, and closes it.
 *
 * Writes artifacts/deployment.json with addresses + tx hashes.
 */
import { createPublicClient, createWalletClient, http, type Address, type Hash } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { DIANA } from "../src/qorechain/config.js";
import { loadParticipants, byRole } from "../src/qorechain/accounts.js";
import { sendNative } from "../src/qorechain/hybrid-signing.js";
import { openWindowMessage, closeWindowMessage, getWindow } from "../src/qorechain/authorization.js";
import { mkdir, writeFile, readFile } from "node:fs/promises";

const chain = {
  id: DIANA.evmChainId,
  name: "qorechain-diana",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [DIANA.evmRpc] } },
} as const;

async function loadArtifact(name: string) {
  const raw = await readFile(`artifacts/contracts/${name}.sol/${name}.json`, "utf8");
  return JSON.parse(raw) as { abi: unknown[]; bytecode: string };
}

async function main() {
  const participants = await loadParticipants();
  const deployer = byRole(participants, "buyer");
  const wallet = createWalletClient({
    account: privateKeyToAccount(deployer.privateKey as `0x${string}`),
    chain,
    transport: http(DIANA.evmRpc),
  });
  const pc = createPublicClient({ chain, transport: http(DIANA.evmRpc) });

  // ---- 1. Open a bounded, unrestricted deployment window for the buyer ----
  // Size the spend cap from the fee fields an EIP-1559 tx will actually carry
  // (maxFeePerGas ≈ 2×baseFee + priority), not eth_gasPrice.
  const fees = await pc.estimateFeesPerGas();
  const maxFee = fees.maxFeePerGas ?? ((await pc.getGasPrice()) * 3n);
  console.log(`maxFeePerGas estimate: ${maxFee} wei`);
  // 3 deployments ≤ 6M gas each → 24M gas units total; the window decrements
  // by gasLimit × maxFeePerGas (not actual gas used), so keep 2× headroom on
  // the fee (viem's maxFeePerGas exceeds the node's base-fee estimate).
  const totalMaxFeeWei = 24_000_000n * maxFee * 2n;
  const maxValueUqor = (totalMaxFeeWei / 1_000_000_000_000n) + 1n; // 1 uqor = 10^12 wei
  console.log(`opening deployment window: 600 blocks, 8 txs, maxValue=${maxValueUqor} uqor`);
  const openRes = await sendNative(
    deployer,
    [openWindowMessage(deployer, { blocks: 600, maxTxs: 8, maxValue: maxValueUqor })],
    { memo: "qorechain-coordination-poc:deployment window" },
  );
  console.log(`deployment window opened: txHash=${openRes.transactionHash} height=${openRes.height}`);

  const w = await getWindow(deployer);
  console.log(`window status: found=${w.found} live=${w.live} maxTxs=${w.maxTxs} maxValue=${w.maxValue}`);

  // ---- 2. Deploy the three contracts through the window ----
  const deployed: Record<string, { address: string; txHash: string }> = {};

  async function deploy(name: string, args: unknown[] = []) {
    const artifact = await loadArtifact(name);
    const { encodeDeployData } = await import("viem");
    const deployData = encodeDeployData({
      abi: artifact.abi as never as never[],
      bytecode: artifact.bytecode as `0x${string}`,
      args: args as never,
    });
    const hash = await wallet.sendTransaction({
      to: null as never,
      data: deployData as `0x${string}`,
      gas: 6_000_000n,
    } as never);
    console.log(`${name} tx: ${hash}`);
    const receipt = await pc.waitForTransactionReceipt({ hash: hash as Hash });
    if (receipt.status !== "success") throw new Error(`${name} deploy failed`);
    const addr = receipt.contractAddress!;
    console.log(`${name} deployed at ${addr} (block ${receipt.blockNumber}, gas ${receipt.gasUsed})`);
    deployed[name] = { address: addr, txHash: hash as string };
    return { address: addr as Address, abi: artifact.abi };
  }

  const verifier = await deploy("PqcVerifier", ["0x0000000000000000000000000000000000000a01", "0x0000000000000000000000000000000000000a02"]);
  const registry = await deploy("CoordinationRegistry", [verifier.address]);
  const target = await deploy("WindowTarget");

  // ---- 3. Close the unrestricted window (revocation is same-block) ----
  const closeRes = await sendNative(deployer, [closeWindowMessage(deployer)], {
    memo: "qorechain-coordination-poc:deployment window closed",
  });
  console.log(`deployment window closed: txHash=${closeRes.transactionHash}`);
  const wAfter = await getWindow(deployer);
  console.log(`window after close: found=${wAfter.found} live=${wAfter.live}`);

  await mkdir("artifacts", { recursive: true });
  const report = {
    network: "qorechain-diana",
    evmChainId: DIANA.evmChainId,
    deployedAt: new Date().toISOString(),
    deployer: deployer.evmAddress,
    deploymentWindow: {
      openTxHash: openRes.transactionHash,
      closeTxHash: closeRes.transactionHash,
      maxValueUqor: String(maxValueUqor),
    },
    contracts: deployed,
  };
  await writeFile("artifacts/deployment.json", JSON.stringify(report, null, 2) + "\n");
  console.log("\nDeployment recorded in artifacts/deployment.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
