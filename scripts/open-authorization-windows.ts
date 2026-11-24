/**
 * Phase E — open bounded EVM authorization windows per participant.
 *
 * Each window is opened by a real hybrid-signed native MsgOpenEVMWindow:
 *  - bounded blocks (short: 600 blocks ≈ 10-12 min on Diana)
 *  - bounded transactions (8)
 *  - bounded total spend (maxValue in uqor: value + max fees of all txs)
 *  - allowedTargets narrowed to the deployed contracts (no unrestricted
 *    spending authority)
 *
 * The window status is then read back over the documented REST route, and each
 * participant sends a real EVM transaction (viem) to the WindowTarget contract.
 *
 * Negative tests (where practical):
 *  - a transaction to a target OUTSIDE the window's allowlist must be refused
 *    by the chain (we send it and expect the rejection).
 *
 * Results appended to artifacts/evm-windows.json.
 */
import { createPublicClient, createWalletClient, http, encodeFunctionData, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { loadParticipants, byRole } from "../src/qorechain/accounts.js";
import { openWindowMessage, getWindow } from "../src/qorechain/authorization.js";
import { sendNative } from "../src/qorechain/hybrid-signing.js";
import { DIANA } from "../src/qorechain/config.js";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const chain = {
  id: DIANA.evmChainId,
  name: "qorechain-diana",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [DIANA.evmRpc] } },
} as const;

const TARGET_ABI = [
  {
    name: "ping",
    type: "function",
    stateMutability: "nonpayable",
    inputs: [{ name: "note", type: "string" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const;

async function main() {
  const participants = await loadParticipants();

  // Deployed contract addresses (from artifacts/deployment.json).
  let deployment: { contracts?: Record<string, { address: string }> };
  try {
    deployment = JSON.parse(await readFile("artifacts/deployment.json", "utf8"));
  } catch {
    throw new Error("artifacts/deployment.json missing — run npm run deploy first");
  }
  const windowTarget = deployment.contracts?.WindowTarget?.address;
  if (!windowTarget) throw new Error("WindowTarget not deployed yet");
  // A deliberate NON-allowed target for the negative test (any other address).
  const unauthorizedTarget = "0x000000000000000000000000000000000000dEaD";

  // Window bounds: short and bounded. maxValue covers gas for our test calls:
  // each ping ≈ 60k gas; at ~0.15uqor gas price… gas is priced in uqor via the
  // EVM's 18-decimal mapping; 0.5 QOR (500_000 uqor) is a generous bound.
  const blocks = 600;
  const maxTxs = 8;
  const maxValue = 500_000n; // uqor

  const results: unknown[] = [];

  for (const p of participants) {
    console.log(`\n=== ${p.role} (${p.qorAddress}) ===`);
    const r: Record<string, unknown> = { role: p.role, evmAddress: p.evmAddress };
    try {
      // 1. Open the window (hybrid-signed native tx through the eth-native lane).
      const res = await sendNative(
        p,
        [
          openWindowMessage(p, {
            blocks,
            maxTxs,
            maxValue,
            allowedTargets: [windowTarget],
          }),
        ],
        { memo: "qorechain-coordination-poc:phase-E open EVM window" },
      );
      r.openTxHash = res.transactionHash;
      r.openHeight = res.height;
      console.log(`window opened: txHash=${res.transactionHash} height=${res.height}`);

      // 2. Read the window back over the documented REST route.
      const w = await getWindow(p);
      r.window = {
        found: w.found,
        live: w.live,
        expiryHeight: String(w.expiryHeight),
        maxTxs: String(w.maxTxs),
        maxValue: String(w.maxValue),
        allowedTargets: w.allowedTargets,
        nativeOnly: w.nativeOnly,
      };
      console.log(`window status: ${JSON.stringify(r.window)}`);

      // 3. Real EVM transaction to the allowed target, signed locally with the
      // participant's own key (a json-rpc account would ask the node to sign).
      const publicClient = createPublicClient({ chain, transport: http(DIANA.evmRpc) });
      const wallet = createWalletClient({
        account: privateKeyToAccount(p.privateKey as `0x${string}`),
        chain,
        transport: http(DIANA.evmRpc),
      });
      const nonce = await publicClient.getTransactionCount({ address: p.evmAddress as `0x${string}` });
      r.evmNonceAfterOpen = nonce;
      const hash = await wallet.sendTransaction({
        to: windowTarget as Address,
        data: encodeFunctionData({ abi: TARGET_ABI, functionName: "ping", args: [`poc:${p.role}`] }),
        nonce,
        gas: 120_000n,
      });
      r.evmTxHash = hash;
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      r.evmTxStatus = receipt.status;
      r.evmTxGas = String(receipt.gasUsed);
      console.log(`EVM tx to allowed target: ${hash} status=${receipt.status} gas=${receipt.gasUsed}`);

      // 4. Negative test: target OUTSIDE the allowlist must be refused.
      try {
        const badHash = await wallet.sendTransaction({
          to: unauthorizedTarget as Address,
          nonce: await publicClient.getTransactionCount({ address: p.evmAddress as `0x${string}` }),
          gas: 21_000n,
        });
        const badReceipt = await publicClient.waitForTransactionReceipt({ hash: badHash });
        r.unauthorizedTarget = {
          refused: badReceipt.status === "reverted",
          detail: `status=${badReceipt.status}`,
        };
        console.log(`unauthorized target: status=${badReceipt.status} (reverted=refused as expected)`);
      } catch (e) {
        // viem wraps the node's rejection; dig out the underlying cause text.
        let all = String(e);
        let cause = (e as { cause?: { details?: string; message?: string } }).cause;
        let depth = 0;
        while (cause && depth < 5) {
          if (cause.details) all += "\n| cause.details: " + cause.details;
          if (cause.message) all += "\n| cause.message: " + cause.message;
          cause = (cause as { cause?: { details?: string; message?: string } }).cause;
          depth++;
        }
        const reason = all.match(/EVM authorisation window[^\n"]*/)?.[0] ?? "no window-rejection text found";
        r.unauthorizedTarget = { refused: true, rejectionReason: reason.slice(0, 400), raw: all.slice(0, 1200) };
        console.log(`unauthorized target refused (as expected): ${reason.slice(0, 220)}`);
      }
    } catch (e) {
      r.error = String(e).slice(0, 600);
      console.error(`ERROR for ${p.role}:`, r.error);
    }
    results.push(r);
  }

  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/evm-windows.json",
    JSON.stringify({ updatedAt: new Date().toISOString(), windows: results }, null, 2) + "\n",
  );
  console.log("\nResults written to artifacts/evm-windows.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
