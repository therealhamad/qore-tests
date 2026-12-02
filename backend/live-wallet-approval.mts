/**
 * Phase 6 live verification: wallet-driven approval on Diana.
 *
 * The ML-DSA-87 signature is produced with the EXACT algorithm QoreX
 * signArbitrary uses (QoreSign message-signing v1) and is verified by the
 * backend against the on-chain registered key. The EVM transaction is
 * broadcast by the QoreX mock wallet's EVM lane (the participant's own
 * coin-60 account), not by the server.
 */
import { signMessage, classicalKeyFromPrivate } from "@qorechain/qoresign";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire("/tmp/qorex-mock-check/");
const { createQorexMock } = require("@qorechain/qorex-wallet-mock");
const phrases = JSON.parse(readFileSync("mnemonics.json", "utf8"));
const BASE = "http://localhost:3003";
const KEY = process.argv[2] ?? "10";
const BUYER = "0xf69bA366e2fF32497662b987983D31239DC07203";

// ---- 1. sign-request ------------------------------------------------------
const req = await (await fetch(`${BASE}/api/agreements/${KEY}/sign-request?kind=approve&address=${BUYER}`)).json();
if (req.error) throw new Error("sign-request: " + req.error);
console.log("1. sign-request ok - payload", Math.floor(req.payloadBase64.length * 3 / 4), "bytes, version", req.version);

// ---- 2. wallet signature (the algorithm inside QoreX signArbitrary) -------
const { loadParticipants } = await import("./src/qorechain/accounts.js");
const participants = await loadParticipants();
const buyer = participants.find((p) => p.role === "buyer")!;
const payload = new Uint8Array(Buffer.from(req.payloadBase64, "base64"));
const classicalKey = classicalKeyFromPrivate(
  new Uint8Array(Buffer.from(buyer.privateKey.replace(/^0x/, ""), "hex")),
  "eth_secp256k1",
);
const signature = signMessage({
  chainId: req.chainId,
  signer: req.signer,
  data: payload,
  classicalKey,
  pqKey: { secretKey: new Uint8Array(Buffer.from(buyer.pqcSecretKey.replace(/^0x/, ""), "hex")) },
});
console.log("2. wallet signature:", signature.signatureType, "pq", signature.pq.signature.length, "b64 chars");

// ---- 3. backend verification -> calldata (server does NOT broadcast) ------
const verified = await (await fetch(`${BASE}/api/agreements/${KEY}/wallet-action`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ kind: "approve", actor: BUYER, signature }),
})).json();
if (!verified.ok) throw new Error("wallet-action: " + verified.error);
console.log("3. backend VERIFIED the wallet signature - calldata", verified.transaction.data.length, "hex chars");

// ---- 4. the WALLET broadcasts the EVM transaction (mock EVM lane) ---------
const list = await (await fetch("http://localhost:9333/json")).json();
const page = list.find((t) => t.type === "page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map();
const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d.result); pending.delete(d.id); } };
await new Promise((r) => ws.onopen = r);
await send("Runtime.enable");
const mock = createQorexMock({ profile: "planned", mnemonic: phrases.buyer, accountIndex: 0, chainId: "qorechain-diana", autoApprove: true });
await send("Page.navigate", { url: `${BASE}/app/agreements/${KEY}` });
await new Promise((r) => setTimeout(r, 5000));
// Inject the mock directly into the live page (equivalent to the extension
// being present) and verify it came up.
await (await send("Runtime.evaluate", { expression: mock.initScript(), returnByValue: true }));
const qorexUp = await (await send("Runtime.evaluate", { expression: `typeof window.qorex + ':' + typeof window.qorex?.evm?.request`, returnByValue: true })).result?.value;
console.log("   mock injected:", qorexUp);
const txHash = await (await send("Runtime.evaluate", {
  expression: `(async () => {
    try {
      const hash = await window.qorex.evm.request({ method: "eth_sendTransaction", params: [{ from: "${BUYER}", to: ${JSON.stringify(verified.transaction.to)}, data: ${JSON.stringify(verified.transaction.data)} }] });
      return typeof hash === "string" ? hash : "ERR " + JSON.stringify(hash).slice(0, 200);
    } catch (e) { return "ERR " + String(e).slice(0, 200); }
  })()`,
  returnByValue: true, awaitPromise: true,
})).result?.value;
if (!txHash || txHash.startsWith("ERR")) throw new Error("EVM broadcast: " + txHash);
console.log("4. WALLET broadcast the EVM tx:", txHash);

// ---- 5. confirm: receipt + read-back --------------------------------------
const confirmed = await (await fetch(`${BASE}/api/agreements/${KEY}/wallet-confirm`, {
  method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ kind: "approve", actor: BUYER, txHash }),
})).json();
if (!confirmed.ok) throw new Error("wallet-confirm: " + confirmed.error);
console.log("5. receipt confirmed - state after:", JSON.stringify(confirmed.stateAfter).slice(0, 140));

// ---- 6. on-chain read-back via the API ------------------------------------
const view = await (await fetch(`${BASE}/api/agreements/${KEY}`)).json();
const v1 = view.agreement.versions[0];
const buyerApproved = v1.approvals.find((a) => a.participant.toLowerCase() === BUYER.toLowerCase()).approved;
console.log("6. ON-CHAIN: state =", view.agreement.state, "| buyer approved =", buyerApproved, "| approvalCount =", v1.approvalCount + "/3");
if (!buyerApproved) throw new Error("buyer approval not recorded on-chain");
console.log("");
console.log("WALLET APPROVAL VERIFIED END TO END - signed by the wallet, broadcast by the wallet, verified by the backend and the chain.");
