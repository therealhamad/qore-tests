/**
 * Phase A — Diana connectivity + precompile availability validation.
 *
 * Nothing is assumed available just because docs list it: every precompile is
 * exercised with a real call carrying valid input. pqcVerify is stateless, so a
 * locally generated ML-DSA-87 signature fully exercises it before any
 * registration exists.
 *
 * Output: console report + artifacts/network-check.json (timestamped).
 */
import { generatePqcKeypair, pqcSign, deriveUnifiedAccount } from "@qorechain/sdk";
import { encodeFunctionData, decodeFunctionResult, toHex } from "viem";
import { DIANA, PQC_VERIFY_PRECOMPILE, PQC_KEY_STATUS_PRECOMPILE } from "../src/qorechain/config.js";
import { evmRpc, restGet } from "../src/qorechain/client.js";
import { mkdir, writeFile } from "node:fs/promises";

const PQC_VERIFY_ABI = [
  {
    name: "pqcVerify",
    type: "function",
    stateMutability: "view",
    inputs: [
      { name: "pubkey", type: "bytes" },
      { name: "signature", type: "bytes" },
      { name: "message", type: "bytes" },
    ],
    outputs: [{ name: "valid", type: "bool" }],
  },
] as const;

const PQC_KEY_STATUS_ABI = [
  {
    name: "pqcKeyStatus",
    type: "function",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" },
      { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" },
      { name: "possessionProven", type: "bool" },
    ],
  },
] as const;

interface Check {
  name: string;
  pass: boolean;
  detail: string;
}

const checks: Check[] = [];
function record(name: string, pass: boolean, detail: string) {
  checks.push({ name, pass, detail });
  console.log(`[${pass ? "PASS" : "FAIL"}] ${name} — ${detail}`);
}

async function main() {
  console.log("Diana Connectivity");
  console.log("==================");
  const started = new Date().toISOString();

  // 1. RPC connection + chain id
  let chainId: string | undefined;
  try {
    chainId = await evmRpc<string>("eth_chainId", []);
    record("RPC connection", true, DIANA.evmRpc);
    record("Chain ID", chainId === "0x2648", `eth_chainId=${chainId} (9800=${chainId === "0x2648" ? "match" : "MISMATCH"})`);
  } catch (e) {
    record("RPC connection", false, String(e));
    await persist(started);
    return;
  }

  // 2. Latest block
  try {
    const blockNumber = await evmRpc<string>("eth_blockNumber", []);
    const block = await evmRpc<{ hash: string; timestamp: string }>("eth_getBlockByNumber", [blockNumber, false]);
    record("Latest block", true, `height=${BigInt(blockNumber)} hash=${block.hash} ts=${block.timestamp}`);
  } catch (e) {
    record("Latest block", false, String(e));
  }

  // 3. Governance parameter: which static precompiles are active
  try {
    const params = await restGet<{ params: { active_static_precompiles?: string[] } }>("/cosmos/evm/vm/v1/params");
    const active = JSON.stringify(params.params.active_static_precompiles ?? []);
    record("active_static_precompiles", true, active);
  } catch (e) {
    record("active_static_precompiles", false, String(e));
  }

  // 4. pqcKeyStatus precompile with a real call (unregistered account → false)
  try {
    const data = encodeFunctionData({
      abi: PQC_KEY_STATUS_ABI,
      functionName: "pqcKeyStatus",
      args: ["0x000000000000000000000000000000000000dEaD"],
    });
    const raw = await evmRpc<string>("eth_call", [{ to: PQC_KEY_STATUS_PRECOMPILE, data }, "latest"]);
    const [registered, algorithmId, pubkey, possessionProven] = decodeFunctionResult({
      abi: PQC_KEY_STATUS_ABI,
      functionName: "pqcKeyStatus",
      data: raw as `0x${string}`,
    });
    record(
      "PQC key status precompile (0x0A02)",
      registered === false && pubkey === "0x",
      `unregistered account → registered=${registered} algo=${algorithmId} pubkeyLen=${(pubkey.length - 2) / 2} possessionProven=${possessionProven}`,
    );
  } catch (e) {
    record("PQC key status precompile (0x0A02)", false, String(e));
  }

  // 5. pqcVerify precompile with a real local ML-DSA-87 signature (stateless)
  try {
    const kp = generatePqcKeypair();
    const message = new TextEncoder().encode("qorechain-coordination-poc:phase-a:probe");
    const signature = pqcSign(kp.secretKey, message);
    const data = encodeFunctionData({
      abi: PQC_VERIFY_ABI,
      functionName: "pqcVerify",
      args: [toHex(kp.publicKey) as `0x${string}`, toHex(signature) as `0x${string}`, toHex(message) as `0x${string}`],
    });
    const raw = await evmRpc<string>("eth_call", [{ to: PQC_VERIFY_PRECOMPILE, data }, "latest"]);
    const valid = decodeFunctionResult({ abi: PQC_VERIFY_ABI, functionName: "pqcVerify", data: raw as `0x${string}` });
    // Negative control: one flipped message byte must return false.
    const badMessage = new Uint8Array(message);
    badMessage[0] ^= 1;
    const badData = encodeFunctionData({
      abi: PQC_VERIFY_ABI,
      functionName: "pqcVerify",
      args: [toHex(kp.publicKey) as `0x${string}`, toHex(signature) as `0x${string}`, toHex(badMessage) as `0x${string}`],
    });
    const badRaw = await evmRpc<string>("eth_call", [{ to: PQC_VERIFY_PRECOMPILE, data: badData }, "latest"]);
    const badResult = decodeFunctionResult({ abi: PQC_VERIFY_ABI, functionName: "pqcVerify", data: badRaw as `0x${string}` });
    record(
      "ML-DSA verification precompile (0x0A01)",
      valid === true && badResult === false,
      `valid sig → ${valid}; tampered message → ${badResult} (expected false)`,
    );
  } catch (e) {
    record("ML-DSA verification precompile (0x0A01)", false, String(e));
  }

  // 6. Native REST key-registry route (with a checksum-valid bech32 address)
  const probe = await deriveUnifiedAccount("abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about");
  try {
    const status = await restGet<Record<string, unknown>>(`/qorechain/pqc/v1/account/${probe.cosmos}`);
    record("PQC key registry REST route", true, `/qorechain/pqc/v1/account/... → ${JSON.stringify(status).slice(0, 120)}`);
  } catch (e) {
    record("PQC key registry REST route", false, String(e).slice(0, 300));
  }

  // 7. EVM window REST route (expect found:false for a fresh address)
  try {
    const w = await restGet<Record<string, unknown>>(`/qorechain/pqc/v1/evm_window/${probe.cosmos}`);
    record("EVM window REST route", true, JSON.stringify(w).slice(0, 160));
  } catch (e) {
    record("EVM window REST route", false, String(e).slice(0, 300));
  }

  await persist(started);
}

async function persist(started: string) {
  await mkdir("artifacts", { recursive: true });
  const report = {
    network: "qorechain-diana",
    evmChainId: DIANA.evmChainId,
    endpoints: DIANA,
    startedAt: started,
    finishedAt: new Date().toISOString(),
    checks,
  };
  await writeFile("artifacts/network-check.json", JSON.stringify(report, null, 2) + "\n");
  const passed = checks.filter((c) => c.pass).length;
  console.log(`\n${passed}/${checks.length} checks passed. Report: artifacts/network-check.json`);
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
