/**
 * Recovery: replace the buyer and supplier participants whose PQ secrets were
 * lost in the rotation incident (see BLOCKERS.md). Logistics (healthy) funds
 * two freshly derived accounts; each registers its ML-DSA-87 key WITH
 * proof-of-possession; a hybrid tx sanity check completes the recovery.
 *
 * - Writes new 24-word mnemonics into mnemonics.json (gitignored).
 * - Rewrites the buyer/supplier entries in .participants.json (gitignored).
 * - Writes artifacts/participant-recovery.json.
 */
import { generateMnemonic } from "@qorechain/sdk";
import { loadParticipants, byRole, participantFromMnemonic, hexToBytes } from "../src/qorechain/accounts.js";
import { sendNative, registerPqcKey } from "../src/qorechain/hybrid-signing.js";
import { MsgSend } from "cosmjs-types/cosmos/bank/v1beta1/tx";
import { fetchPqcStatus, pqcStatusPublicKey } from "@qorechain/sdk";
import { DIANA, type Role } from "../src/qorechain/config.js";
import { toHex } from "../src/qorechain/hex.js";
import { readFile, writeFile, mkdir } from "node:fs/promises";

const FUND_UQOR = 20_000_000n; // 20 QOR per fresh account

async function main() {
  const participants = await loadParticipants();
  const funder = byRole(participants, "logistics");
  const mnemonics = JSON.parse(await readFile("mnemonics.json", "utf8"));
  const keystore = JSON.parse(await readFile(".participants.json", "utf8"));
  const report: Record<string, unknown> = { recoveredAt: new Date().toISOString(), roles: [] };

  for (const role of ["buyer", "supplier"] as Role[]) {
    console.log(`\n=== recovering ${role} ===`);
    const mnemonic = generateMnemonic(256);
    mnemonics[role] = mnemonic;
    const p = await participantFromMnemonic(role, mnemonic);
    console.log(`new ${role}: ${p.evmAddress} / ${p.qorAddress}`);

    // 1. Fund from logistics (hybrid-signed native tx).
    const fund = await sendNative(funder, [{
      typeUrl: "/cosmos.bank.v1beta1.MsgSend",
      value: MsgSend.fromPartial({
        fromAddress: funder.qorAddress,
        toAddress: p.qorAddress,
        amount: [{ denom: DIANA.denom, amount: FUND_UQOR.toString() }],
      }),
    }], { memo: "poc: recover participant funding" });
    console.log(`funded ${role} with ${FUND_UQOR} uqor: tx=${fund.transactionHash}`);

    // 2. Register the ML-DSA-87 key with proof-of-possession.
    const reg = await registerPqcKey(p);
    console.log(`pqc key registered: tx=${reg.txHash} keyMatches=${reg.keyMatches}`);

    // 3. Verify possessionProven on-chain.
    const st = await fetchPqcStatus({ rest: DIANA.rest, address: p.qorAddress });
    const pk = pqcStatusPublicKey(st);
    const matches = pk ? toHex(pk).toLowerCase() === p.pqcPublicKey.toLowerCase() : false;
    console.log(`possessionProven=${st.possessionProven} keyMatches=${matches}`);
    if (!st.possessionProven || !matches) throw new Error(`${role}: recovery did not produce a proven key`);

    // 4. Hybrid tx sanity check (1 uqor self-send).
    const probe = await sendNative(p, [{
      typeUrl: "/cosmos.bank.v1beta1.MsgSend",
      value: MsgSend.fromPartial({
        fromAddress: p.qorAddress,
        toAddress: p.qorAddress,
        amount: [{ denom: DIANA.denom, amount: "1" }],
      }),
    }], { memo: "poc: hybrid sanity after recovery" });
    console.log(`hybrid tx OK: tx=${probe.transactionHash}`);

    // 5. Replace the keystore + mnemonic entries.
    const entryIdx = keystore.participants.findIndex((x: { role?: string }) => x.role === role);
    keystore.participants[entryIdx] = {
      role,
      mnemonic: p.mnemonic,
      privateKey: p.privateKey,
      publicKey: p.publicKey,
      evmAddress: p.evmAddress,
      qorAddress: p.qorAddress,
      pqcPublicKey: p.pqcPublicKey,
      pqcSecretKey: p.pqcSecretKey,
    };
    (report.roles as unknown[]).push({
      role,
      evmAddress: p.evmAddress,
      qorAddress: p.qorAddress,
      fundingTx: fund.transactionHash,
      registrationTx: reg.txHash,
      sanityTx: probe.transactionHash,
      possessionProven: st.possessionProven,
    });
  }

  await writeFile("mnemonics.json", JSON.stringify(mnemonics, null, 2) + "\n");
  await writeFile(".participants.json", JSON.stringify(keystore, null, 2) + "\n");
  await mkdir("artifacts", { recursive: true });
  await writeFile("artifacts/participant-recovery.json", JSON.stringify(report, null, 2) + "\n");
  console.log("\nrecovery report written to artifacts/participant-recovery.json");
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
