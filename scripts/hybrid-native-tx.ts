/**
 * Phase D — hybrid Native transactions (secp256k1 + ML-DSA-87) per participant.
 *
 * Each participant signs a real bank MsgSend (1 uqor to themselves — the tx is
 * the point, not the transfer) through the SDK's eth-native hybrid path
 * (`EthNativeSigner` → `signHybridEth`): the ML-DSA-87 extension covers the
 * hybrid sign-bytes v2 form of the body WITHOUT the extension, and the
 * classical eth-secp256k1 signature covers the FINAL body via SIGN_MODE_DIRECT
 * (keccak256 hash). The exact signed bytes are broadcast over the consensus
 * RPC and must be accepted by the chain.
 *
 * Local negative test: corrupt one byte of the signed TxRaw and verify
 * `verifyHybridTx` rejects it (SDK-local verification of the exact broadcast
 * bytes).
 *
 * Results written to artifacts/hybrid-transactions.json.
 */
import { verifyHybridTx } from "@qorechain/qoresign";
import { loadParticipants, hexToBytes } from "../src/qorechain/accounts.js";
import { cometBroadcaster, ethNativeSignerFor, fetchAccountInfo, signBytesVersion } from "../src/qorechain/hybrid-signing.js";
import { DIANA } from "../src/qorechain/config.js";
import { mkdir, writeFile } from "node:fs/promises";

const MSG_SEND = (p: { qorAddress: string }) => ({
  typeUrl: "/cosmos.bank.v1beta1.MsgSend",
  value: {
    fromAddress: p.qorAddress,
    toAddress: p.qorAddress,
    amount: [{ denom: DIANA.denom, amount: "1" }],
  },
});

interface RoleResult {
  role: string;
  qorAddress: string;
  txHash?: string;
  height?: number;
  gasUsed?: number;
  localVerification?: { valid: boolean; corruptedRejected: boolean };
  error?: string;
}

async function main() {
  const participants = await loadParticipants();
  const results: RoleResult[] = [];

  for (const p of participants) {
    console.log(`\n=== ${p.role} (${p.qorAddress}) ===`);
    const r: RoleResult = { role: p.role, qorAddress: p.qorAddress };
    try {
      const [{ accountNumber, sequence }, signBytesV] = await Promise.all([
        fetchAccountInfo(p.qorAddress),
        signBytesVersion(),
      ]);
      console.log(`accountNumber=${accountNumber} sequence=${sequence} signBytes=${signBytesV}`);

      const signer = ethNativeSignerFor(p);
      // Sign WITHOUT broadcasting to obtain the exact TxRaw bytes for local
      // verification; the same bytes are then broadcast verbatim.
      const built = signer.sign({
        chainId: DIANA.nativeChainId,
        accountNumber,
        sequence,
        messages: [MSG_SEND(p)],
        fee: { amount: [{ denom: DIANA.denom, amount: "75000" }], gas: "500000" },
        memo: "qorechain-coordination-poc:phase-D hybrid signing",
        signBytesVersion: signBytesV,
      });

      // Local verification of the exact broadcast bytes. verifyHybridTx
      // re-derives the sign bytes from the TxRaw and checks BOTH signature
      // layers; it needs the signer's compressed secp256k1 public key plus the
      // chain/account binding the builder consumed.
      const classicalPublicKey = hexToBytes(p.publicKey);
      const verified = verifyHybridTx({
        txBytes: built.txRawBytes,
        chainId: DIANA.nativeChainId,
        accountNumber,
        classicalKeyType: "eth_secp256k1",
        classicalPublicKey,
        pqPublicKey: hexToBytes(p.pqcPublicKey),
      });
      // Negative control: flip one byte inside the signed tx.
      const corrupted = new Uint8Array(built.txRawBytes);
      corrupted[corrupted.length - 100] ^= 0x01;
      let corruptedRejected = true;
      try {
        const bad = verifyHybridTx({
          txBytes: corrupted,
          chainId: DIANA.nativeChainId,
          accountNumber,
          classicalKeyType: "eth_secp256k1",
          classicalPublicKey,
          pqPublicKey: hexToBytes(p.pqcPublicKey),
        });
        corruptedRejected = !bad.valid;
      } catch {
        corruptedRejected = true; // thrown = rejected
      }
      r.localVerification = { valid: verified.valid, corruptedRejected };
      console.log(
        `local verifyHybridTx: valid=${verified.valid} corruptedRejected=${corruptedRejected}`,
      );

      // Broadcast the EXACT signed bytes over the consensus RPC.
      const res = await cometBroadcaster().broadcastTx(built.txRawBytes);
      if (res.code !== 0) throw new Error(`broadcast failed code=${res.code}: ${res.rawLog?.slice(0, 300)}`);
      r.txHash = res.transactionHash;
      r.height = res.height;
      r.gasUsed = Number(res.gasUsed ?? 0);
      console.log(`broadcast OK: txHash=${res.transactionHash} height=${res.height} gas=${res.gasUsed}`);
    } catch (e) {
      r.error = String(e).slice(0, 500);
      console.error(`ERROR for ${p.role}:`, r.error);
    }
    results.push(r);
  }

  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/hybrid-transactions.json",
    JSON.stringify({ updatedAt: new Date().toISOString(), transactions: results }, null, 2) + "\n",
  );
  console.log("\nResults written to artifacts/hybrid-transactions.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
