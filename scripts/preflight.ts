/**
 * Demo preflight — run BEFORE any demo. Read-only: it never rotates keys,
 * never overwrites secrets, never executes lifecycle operations.
 *
 * Checks:
 *   1. Network connectivity + chain ids (EVM 9800, native qorechain-diana).
 *   2. PQC precompiles at the configured addresses, with a REAL positive and
 *      negative pqcVerify using a locally generated throwaway keypair.
 *   3. Deployed contracts exist (code present) per artifacts/deployment.json.
 *   4. Each participant: address known, PQC key registered, algorithm ML-DSA-87,
 *      public key matches the local keystore, possessionProven == true,
 *      balance above the demo threshold, and a local sign/verify roundtrip
 *      (proves the keystore's secret matches its public key).
 *   5. TS ⇄ Solidity message byte parity against the DEPLOYED registry.
 *   6. Agreement state readback (informational).
 *
 * Fails loudly with actionable messages. Prints NO secret material.
 * Run: npm run preflight
 */
import { createPublicClient, http, encodeFunctionData, type Address } from "viem";
import { generatePqcKeypair, pqcSign } from "@qorechain/sdk";
import { loadParticipants } from "../src/qorechain/accounts.js";
import { DIANA, PQC_VERIFY_PRECOMPILE, PQC_KEY_STATUS_PRECOMPILE, ML_DSA_87 } from "../src/qorechain/config.js";
import { REGISTRY_ABI, VERIFIER_ABI, publicClient, dianaChain } from "../src/agreements/registry-client.js";
import { approvalMessage, resolutionMessage, completionMessage } from "../src/agreements/commitments.js";
import { hexToBytes } from "../src/qorechain/accounts.js";
import { toHex } from "../src/qorechain/hex.js";
import { readFile } from "node:fs/promises";

const MIN_BALANCE_UQOR = 2_000_000n; // 2 QOR — enough for windows + a full demo

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name} — ${detail}`);
  if (!ok) failures++;
}

async function main() {
  const pc = publicClient();

  // 1. Network + chain ids.
  try {
    const chainId = await pc.getChainId();
    check("EVM RPC reachable", true, DIANA.evmRpc);
    check("EVM chain id", chainId === DIANA.evmChainId, `got ${chainId}, want ${DIANA.evmChainId}`);
  } catch (e) {
    check("EVM RPC reachable", false, `${DIANA.evmRpc}: ${String(e).slice(0, 120)}`);
  }
  try {
    const res = await fetch(`${DIANA.rest}/cosmos/base/tendermint/v1beta1/node_info`);
    const body = await res.json() as { default_node_info?: { network?: string }, node_info?: { network?: string } };
    const network = body.default_node_info?.network ?? body.node_info?.network;
    check("REST reachable + native chain id", network === DIANA.nativeChainId, `got ${network}, want ${DIANA.nativeChainId}`);
  } catch (e) {
    check("REST reachable", false, `${DIANA.rest}: ${String(e).slice(0, 120)}`);
  }

  // 2. Precompiles: real positive + negative pqcVerify (throwaway keypair).
  try {
    const kp = generatePqcKeypair();
    const message = new TextEncoder().encode("preflight pqcVerify probe");
    const sig = pqcSign(kp.secretKey, message);
    const verifyAbi = [{
      name: "pqcVerify", type: "function", stateMutability: "view",
      inputs: [{ name: "pubkey", type: "bytes" }, { name: "signature", type: "bytes" }, { name: "message", type: "bytes" }],
      outputs: [{ type: "bool" }],
    }] as const;
    const call = async (s: Uint8Array) => (await pc.call({
      to: PQC_VERIFY_PRECOMPILE as Address,
      data: encodeFunctionData({ abi: verifyAbi, functionName: "pqcVerify", args: [toHex(kp.publicKey) as `0x${string}`, toHex(s) as `0x${string}`, toHex(message) as `0x${string}`] }),
    })).data;
    const positive = (await call(sig)) === "0x" + "00".repeat(31) + "01";
    const corrupted = new Uint8Array(sig);
    corrupted[0] ^= 0xff;
    const negative = (await call(corrupted)) === "0x" + "00".repeat(32);
    check("pqcVerify precompile (0x0A01) positive", positive, "valid ML-DSA-87 signature verifies");
    check("pqcVerify precompile (0x0A01) negative", negative, "corrupted signature rejected");
  } catch (e) {
    check("pqcVerify precompile", false, String(e).slice(0, 160));
  }

  // 3. Deployed contracts.
  let registry: Address | undefined;
  let verifier: Address | undefined;
  try {
    const dep = JSON.parse(await readFile("artifacts/deployment.json", "utf8"));
    registry = dep.contracts.CoordinationRegistry.address;
    verifier = dep.contracts.PqcVerifier.address;
    for (const [name, addr] of [["CoordinationRegistry", registry], ["PqcVerifier", verifier]] as const) {
      const code = await pc.getCode({ address: addr as Address });
      check(`${name} deployed`, Boolean(code && code !== "0x"), `${addr}`);
    }
  } catch {
    check("deployment.json present", false, "run npm run deploy first");
  }

  // 4. Participants.
  let participants;
  try {
    participants = await loadParticipants();
  } catch (e) {
    check("participant keystore", false, String(e).slice(0, 120));
    return finish();
  }
  const statusAbi = [{
    name: "pqcKeyStatus", type: "function", stateMutability: "view",
    inputs: [{ name: "a", type: "address" }],
    outputs: [
      { name: "registered", type: "bool" }, { name: "algorithmId", type: "uint8" },
      { name: "pubkey", type: "bytes" }, { name: "possessionProven", type: "bool" },
    ],
  }] as const;

  for (const p of participants) {
    try {
      // On-chain status via the PRECOMPILE (authoritative), not just REST.
      const st = await pc.call({
        to: PQC_KEY_STATUS_PRECOMPILE as Address,
        data: encodeFunctionData({ abi: statusAbi, functionName: "pqcKeyStatus", args: [p.evmAddress as Address] }),
      });
      const raw = (st.data ?? "0x").slice(2);
      const registered = raw.slice(0, 64).endsWith("1");
      const algorithmId = Number(BigInt("0x" + raw.slice(64, 128)));
      const pubOffset = Number(BigInt("0x" + raw.slice(128, 192)));
      const pubLen = Number(BigInt("0x" + raw.slice(pubOffset * 2, (pubOffset + 32) * 2)));
      const pubHex = "0x" + raw.slice((pubOffset + 32) * 2, (pubOffset + 32) * 2 + pubLen * 2);
      const proven = raw.slice(192, 256).endsWith("1");
      const keyMatches = pubHex.toLowerCase() === p.pqcPublicKey.toLowerCase();
      check(`${p.role}: PQC key registered + ML-DSA-87 + proven`,
        registered && algorithmId === 1 && proven && keyMatches,
        `registered=${registered} algo=${algorithmId} proven=${proven} keyMatches=${keyMatches} (${p.qorAddress})`);
    } catch (e) {
      check(`${p.role}: PQC key status`, false, String(e).slice(0, 140));
    }
    try {
      // Keystore integrity: the stored secret must produce the stored public key.
      const kp = generatePqcKeypair(hexToBytes(p.pqcSecretKey).slice(0, 32));
      // NOTE: generatePqcKeypair(seed) derives from a 32-byte seed; the stored
      // secret is a full 4896-byte key, so instead do a sign/verify roundtrip.
      const message = new TextEncoder().encode(`preflight roundtrip ${p.role}`);
      const sig = pqcSign(hexToBytes(p.pqcSecretKey), message);
      const { pqcVerify } = await import("@qorechain/sdk");
      const ok = pqcVerify(hexToBytes(p.pqcPublicKey), message, sig);
      check(`${p.role}: keystore sign/verify roundtrip`, ok, "local secret matches local public key");
    } catch (e) {
      check(`${p.role}: keystore roundtrip`, false, String(e).slice(0, 140));
    }
    try {
      const bal = await pc.getBalance({ address: p.evmAddress as Address });
      check(`${p.role}: balance`, bal >= MIN_BALANCE_UQOR * 10n ** 12n, `${Number(bal) / 10 ** 18} QOR (wei) ≥ ${MIN_BALANCE_UQOR} uqor`);
    } catch (e) {
      check(`${p.role}: balance`, false, String(e).slice(0, 120));
    }
  }

  // 5. TS ⇄ Solidity message parity against the DEPLOYED registry.
  if (registry && participants?.length === 3) {
    try {
      const key = await pc.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "nextAgreementId" });
      const probeKey = key; // next key to be created — safe to build messages for
      const buyer = participants[0];
      const sol = await pc.readContract({
        address: registry, abi: REGISTRY_ABI, functionName: "approvalMessage",
        args: [probeKey, 1, buyer.evmAddress as Address],
      }).catch(() => null);
      // approvalMessage reverts for a not-yet-created agreement; use the latest
      // existing agreement instead.
      const existing = key - 1n;
      if (existing >= 1n) {
        const solMsg = await pc.readContract({
          address: registry, abi: REGISTRY_ABI, functionName: "approvalMessage",
          args: [existing, 1, buyer.evmAddress as Address],
        });
        const tsMsg = toHex(approvalMessage(DIANA.nativeChainId, DIANA.evmChainId, registry, buyer.evmAddress, existing, 1, new Uint8Array(32).fill(1)));
        // The commitment differs (we don't know the on-chain one here) — compare
        // only the PREFIX up to and including the chain-id word (framing +
        // domain + chainid), which is the part most at risk of drift.
        const prefixLen = 2 + (("qorechain-msg-v1|" + DIANA.nativeChainId + "|").length + "qorechain-coordination-poc:v1:commitment".length + 64) * 2;
        check("message parity (framing+domain+chainid prefix)", solMsg.slice(0, prefixLen).toLowerCase() === tsMsg.slice(0, prefixLen).toLowerCase(), `agreement ${existing} v1`);
      } else {
        // No agreement on a fresh registry is normal before the first demo run;
        // the E2E itself byte-compares approval messages for every approval.
        console.log("[INFO] message parity: no agreement on this registry yet — skipped (byte parity is exercised by test/MessageParity.test.ts and the E2E)");
      }
      void probeKey;
    } catch (e) {
      check("message parity", false, String(e).slice(0, 140));
    }
  }

  // 6. Agreement state (informational).
  if (registry) {
    try {
      const next = await pc.readContract({ address: registry, abi: REGISTRY_ABI, functionName: "nextAgreementId" });
      console.log(`[INFO] registry nextAgreementId=${next} (agreements 1..${next - 1n} exist; the demo will create #${next})`);
    } catch { /* informational only */ }
  }

  return finish();
}

function finish(): never {
  if (failures > 0) {
    console.error(`\nPREFLIGHT FAILED: ${failures} check(s) failed. Fix the [FAIL] items above before the demo.`);
    process.exit(1);
  }
  console.log("\nPREFLIGHT PASSED — ready for the demo.");
  process.exit(0);
}

main().catch((e) => {
  console.error("PREFLIGHT ERROR", e);
  process.exit(1);
});
