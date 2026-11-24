/**
 * Message byte-parity tests — the TS message builders (src/agreements/commitments.ts)
 * must produce byte-for-byte identical messages to the Solidity view helpers on
 * CoordinationRegistry. This is stronger than "a signature verifies": it pins
 * the exact bytes both sides must agree on.
 *
 * Run: npx hardhat test test/MessageParity.test.ts
 */
import { expect } from "chai";
import { network } from "hardhat";
import { zeroPadValue, concat as viemConcat, toUtf8Bytes, toBeHex } from "ethers";
import {
  approvalMessage as tsApproval,
  resolutionMessage as tsResolution,
  completionMessage as tsCompletion,
  QORESIGN_MSG_DOMAIN,
  APPROVAL_DOMAIN,
  RESOLUTION_DOMAIN,
  COMPLETION_DOMAIN,
} from "../src/agreements/commitments.js";
import { toHex } from "../src/qorechain/hex.js";

function hexToBytes(hex: string): Uint8Array {
  return new Uint8Array(Buffer.from(hex.replace(/^0x/, ""), "hex"));
}

const { ethers, networkHelpers } = await network.create();

const CHAIN = "qorechain-diana";
const EVM_CHAIN_ID = Number((await ethers.provider.getNetwork()).chainId);

async function deployFixture() {
  const [buyer, supplier, logistics] = await ethers.getSigners();
  const mock = await ethers.deployContract("PqcVerifierMock");
  const verifier = await ethers.deployContract("PqcVerifier", [await mock.getAddress(), await mock.getAddress()]);
  const registry = await ethers.deployContract("CoordinationRegistry", [await verifier.getAddress()]);
  const registryAddress = await registry.getAddress();
  const C1 = "0x" + "11".repeat(32);
  const C2 = "0x" + "22".repeat(32);
  const DUMMY = "0x" + "ab".repeat(2592);
  await mock.setKey(buyer.address, DUMMY, true);
  await mock.setKey(supplier.address, DUMMY, true);
  await mock.setKey(logistics.address, DUMMY, true);
  const am = (who: string, version: number, commitment: string) =>
    viemConcat([
      toUtf8Bytes(QORESIGN_MSG_DOMAIN + CHAIN + "|" + APPROVAL_DOMAIN),
      zeroPadValue(toBeHex(EVM_CHAIN_ID), 32),
      registryAddress, who,
      zeroPadValue(toBeHex(1n), 32),
      zeroPadValue(toBeHex(version), 4),
      commitment,
    ]);
  await mock.setValid(DUMMY, "0x0101", am(buyer.address, 1, C1), true);
  await mock.setValid(DUMMY, "0x0202", am(supplier.address, 1, C1), true);
  await mock.setValid(DUMMY, "0x0303", am(logistics.address, 1, C1), true);
  await registry.connect(buyer).createAgreement("PARITY-1", [buyer.address, supplier.address, logistics.address], C1);
  await registry.connect(buyer).approve(1, 1, "0x0101");
  await registry.connect(supplier).approve(1, 1, "0x0202");
  await registry.connect(logistics).approve(1, 1, "0x0303");
  await registry.connect(buyer).amendAgreement(1, C2); // creates version 2
  await registry.connect(buyer).openDispute(1, "parity"); // dispute nonce 1
  return { registry, registryAddress, buyer, supplier, logistics, C1, C2 };
}

describe("TS ⇄ Solidity message byte parity", function () {
  async function setup() {
    return networkHelpers.loadFixture(deployFixture);
  }

  function bytesEqual(a: string, b: Uint8Array): boolean {
    return a.toLowerCase() === toHex(b).toLowerCase();
  }

  it("approval message: TS builder == contract approvalMessage()", async function () {
    const { registry, registryAddress, buyer, C1, C2 } = await setup();
    for (const [key, version, commitment] of [
      [1n, 1, C1],
      [1n, 2, C2],
    ] as const) {
      const sol = await registry.approvalMessage(key, version, buyer.address);
      const ts = tsApproval(CHAIN, EVM_CHAIN_ID, registryAddress, buyer.address, key, version, hexToBytes(commitment));
      expect(bytesEqual(sol, ts), `approval key=${key} v=${version}`).to.equal(true);
    }
  });

  it("resolution message: TS builder == contract resolutionMessage()", async function () {
    const { registry, registryAddress, buyer, C2 } = await setup();
    // Current state: Disputed, nonce 1, version 2, commitment C2.
    const sol = await registry.resolutionMessage(1n, buyer.address, true);
    const ts = tsResolution(CHAIN, EVM_CHAIN_ID, registryAddress, buyer.address, 1n, 1, 2, hexToBytes(C2), true);
    expect(bytesEqual(sol, ts)).to.equal(true);
    const solFalse = await registry.resolutionMessage(1n, buyer.address, false);
    const tsFalse = tsResolution(CHAIN, EVM_CHAIN_ID, registryAddress, buyer.address, 1n, 1, 2, hexToBytes(C2), false);
    expect(bytesEqual(solFalse, tsFalse)).to.equal(true);
  });

  it("completion message: TS builder == contract completionMessage()", async function () {
    const { registry, registryAddress, buyer, C2 } = await setup();
    const sol = await registry.completionMessage(1n, buyer.address);
    const ts = tsCompletion(CHAIN, EVM_CHAIN_ID, registryAddress, buyer.address, 1n, 2, hexToBytes(C2));
    expect(bytesEqual(sol, ts)).to.equal(true);
  });

  it("the EVM chain id is bound inside every payload (u256be)", async function () {
    const { registry, registryAddress, buyer, C2 } = await setup();
    const sol = await registry.completionMessage(1n, buyer.address);
    // The payload (after the QoreSign framing) starts with the domain, then
    // the 32-byte big-endian EVM chain id. Verify the exact bytes are present.
    const framing = Buffer.from(
      QORESIGN_MSG_DOMAIN + CHAIN + "|", "utf8",
    ).toString("hex");
    const domain = Buffer.from(COMPLETION_DOMAIN, "utf8").toString("hex");
    const chainIdWord = EVM_CHAIN_ID.toString(16).padStart(64, "0");
    const expectedPrefix = "0x" + framing + domain + chainIdWord;
    expect(sol.slice(0, expectedPrefix.length).toLowerCase()).to.equal(expectedPrefix.toLowerCase());
    void registryAddress; void buyer;
  });

  it("domain constants match between TS and the contract source", async function () {
    // The Solidity constants are private; pin them here so a silent change on
    // either side breaks this test.
    expect(APPROVAL_DOMAIN).to.equal("qorechain-coordination-poc:v1:commitment");
    expect(RESOLUTION_DOMAIN).to.equal("qorechain-coordination-poc:v1:resolution");
    expect(COMPLETION_DOMAIN).to.equal("qorechain-coordination-poc:v1:completion");
    expect(QORESIGN_MSG_DOMAIN).to.equal("qorechain-msg-v1|");
    const { registry } = await setup();
    // The framed output embeds the chain id string.
    const sol = await registry.completionMessage(1n, (await ethers.getSigners())[0].address);
    expect(sol.slice(2, 2 + (QORESIGN_MSG_DOMAIN + CHAIN + "|").length * 2)).to.equal(
      Buffer.from(QORESIGN_MSG_DOMAIN + CHAIN + "|", "utf8").toString("hex"),
    );
  });
});
