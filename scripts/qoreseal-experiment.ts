/**
 * Phase J — QoreSeal experiment on Diana.
 *
 * 1. Each participant derives a QoreSeal keypair from their own mnemonic
 *    (ML-KEM-1024 + X25519) and registers the ML-KEM key on-chain (real tx).
 * 2. Buyer seals a confidential delivery note to supplier + logistics
 *    (hybrid ML-KEM-1024 + X25519 mode, AAD binds the agreement key).
 * 3. Recipients open it; negative controls: wrong AAD, wrong keys.
 *
 * Writes artifacts/qoreseal-experiment.json.
 */
import { seal, open, sealKeysFromSeed, sealSeedFromMnemonic } from "@qorechain/qoreseal";
import { msg } from "@qorechain/sdk";
import { loadParticipants, byRole } from "../src/qorechain/accounts.js";
import { sendNative } from "../src/qorechain/hybrid-signing.js";
import { DIANA } from "../src/qorechain/config.js";
import { mkdir, writeFile } from "node:fs/promises";

interface Step {
  step: string;
  ok: boolean;
  detail: string;
  txHash?: string;
}

const steps: Step[] = [];
function record(step: string, ok: boolean, detail: string, txHash?: string) {
  steps.push({ step, ok, detail, txHash });
  console.log(`[${ok ? "OK" : "FAIL"}] ${step} — ${detail}`);
}

async function main() {
  const participants = await loadParticipants();
  const buyer = byRole(participants, "buyer");
  const supplier = byRole(participants, "supplier");
  const logistics = byRole(participants, "logistics");

  // 1. Derive seal keys from each participant's own mnemonic (index 0).
  const keys = new Map<string, ReturnType<typeof sealKeysFromSeed>>();
  for (const p of participants) {
    if (!p.mnemonic) throw new Error(`${p.role} has no mnemonic in the keystore`);
    keys.set(p.role, sealKeysFromSeed(sealSeedFromMnemonic({ mnemonic: p.mnemonic, index: 0 })));
  }

  // 2. Register ML-KEM-1024 keys on-chain (real hybrid-signed txs).
  for (const p of participants) {
    const k = keys.get(p.role)!;
    const msgObj = msg.pqc.registerKemKey({ sender: p.qorAddress, algorithmId: 2, publicKey: k.mlkemPublicKey });
    try {
      const res = await sendNative(p, [msgObj], { memo: "poc: register KEM key (qoreseal)" });
      record(`register KEM key (${p.role})`, true, `mlkem pubkey ${k.mlkemPublicKey.length}B`, res.transactionHash);
    } catch (e) {
      // Re-registering replaces the key, so a refusal here is a real failure.
      record(`register KEM key (${p.role})`, false, String(e).slice(0, 200));
    }
  }

  // 3. Buyer seals a confidential delivery note to supplier + logistics.
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      agreementId: "QC-POC-001",
      note: "Delivery manifest: 92 of 100 units received, 8 units damaged in transit. Claim ref DM-2026-0912.",
      photos: "ipfs://placeholder",
    }),
  );
  const aad = new TextEncoder().encode(`qorechain-coordination|agreement-key:4|delivery-manifest`);
  const envelope = seal({
    chainId: DIANA.nativeChainId,
    purpose: "delivery-manifest",
    recipients: [
      { mlkemPublicKey: keys.get("supplier")!.mlkemPublicKey, x25519PublicKey: keys.get("supplier")!.x25519PublicKey },
      { mlkemPublicKey: keys.get("logistics")!.mlkemPublicKey, x25519PublicKey: keys.get("logistics")!.x25519PublicKey },
    ],
    plaintext,
    aad,
    mode: "hybrid",
  });
  record("seal (buyer → supplier+logistics, hybrid)", true, `envelope ${envelope.length}B for ${plaintext.length}B plaintext`);

  // 4. Recipients open it.
  for (const role of ["supplier", "logistics"] as const) {
    try {
      const opened = open({ chainId: DIANA.nativeChainId, purpose: "delivery-manifest", envelope, keys: keys.get(role)!, aad });
      const matches = Buffer.from(opened).equals(Buffer.from(plaintext));
      record(`open (${role})`, matches, `plaintext matches=${matches}`);
    } catch (e) {
      record(`open (${role})`, false, String(e).slice(0, 200));
    }
  }

  // 5. Negative controls.
  try {
    open({ chainId: DIANA.nativeChainId, purpose: "delivery-manifest", envelope, keys: keys.get("buyer")!, aad });
    record("negative: non-recipient cannot open", false, "open SUCCEEDED (should fail)");
  } catch (e) {
    record("negative: non-recipient cannot open", true, `refused: ${String(e).slice(0, 120)}`);
  }
  try {
    open({
      chainId: DIANA.nativeChainId,
      purpose: "delivery-manifest",
      envelope,
      keys: keys.get("supplier")!,
      aad: new TextEncoder().encode("qorechain-coordination|agreement-key:5|delivery-manifest"),
    });
    record("negative: wrong AAD refused", false, "open SUCCEEDED (should fail)");
  } catch (e) {
    record("negative: wrong AAD refused", true, `refused: ${String(e).slice(0, 120)}`);
  }

  const allOk = steps.every((s) => s.ok);
  await mkdir("artifacts", { recursive: true });
  await writeFile(
    "artifacts/qoreseal-experiment.json",
    JSON.stringify({
      ranAt: new Date().toISOString(),
      chainId: DIANA.nativeChainId,
      mode: "hybrid (ML-KEM-1024 + X25519)",
      allOk,
      envelopeSizeBytes: envelope.length,
      plaintextSizeBytes: plaintext.length,
      steps,
    }, null, 2) + "\n",
  );
  console.log(`\nqoreseal experiment ${allOk ? "PASSED" : "FAILED"} — artifacts/qoreseal-experiment.json`);
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
