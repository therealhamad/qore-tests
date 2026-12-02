/**
 * CoordinationRegistry tests — run on the local Hardhat network with
 * PqcVerifierMock standing in for the Diana precompiles.
 *
 * These tests validate the registry's state machine, authorization rules,
 * replay protection and message binding. They are NOT cryptographic
 * integration tests: the mock returns whatever the test configures. Real
 * ML-DSA verification through the actual precompiles is exercised on Diana —
 * never report mock results as precompile results.
 *
 * The message-building helpers here mirror src/agreements/commitments.ts and
 * are checked byte-for-byte against the contract's own view helpers in
 * test/MessageParity.test.ts.
 *
 * Run: npx hardhat test test/CoordinationRegistry.test.ts
 */
import { expect } from "chai";
import { network } from "hardhat";
import { zeroPadValue, concat as viemConcat, toUtf8Bytes, toBeHex } from "ethers";

const { ethers, networkHelpers } = await network.create();

const CHAIN_ID = "qorechain-diana";
// The EVM chain id of the local test network (the contract binds
// block.chainid into every signed message).
const EVM_CHAIN_ID = (await ethers.provider.getNetwork()).chainId; // 31337n locally
const QORESIGN_PREFIX = "qorechain-msg-v1|" + CHAIN_ID + "|";
const DOMAIN = "qorechain-coordination-poc:v1:commitment";
const RESOLUTION_DOMAIN = "qorechain-coordination-poc:v1:resolution";
const COMPLETION_DOMAIN = "qorechain-coordination-poc:v1:completion";
// 2592-byte dummy public key (PqcVerifier enforces the ML-DSA-87 key length).
const DUMMY_PUBKEY = "0x" + "ab".repeat(2592);

function u256be(n: bigint | number): string {
  return zeroPadValue(toBeHex(BigInt(n)), 32);
}
function u32be(n: number): string {
  return zeroPadValue(toBeHex(n), 4);
}

async function approvalMessage(
  registryAddress: string,
  participant: string,
  agreementKey: bigint | number,
  version: number,
  commitment: string,
): Promise<string> {
  return viemConcat([
    toUtf8Bytes(QORESIGN_PREFIX + DOMAIN),
    u256be(EVM_CHAIN_ID),
    registryAddress,
    participant,
    u256be(agreementKey),
    u32be(version),
    commitment,
  ]);
}

function resolutionMessage(
  registryAddress: string,
  participant: string,
  key: bigint,
  disputeNonce: number,
  version: number,
  commitment: string,
  resume: boolean,
): string {
  return viemConcat([
    toUtf8Bytes(QORESIGN_PREFIX + RESOLUTION_DOMAIN),
    u256be(EVM_CHAIN_ID),
    registryAddress,
    participant,
    u256be(key),
    u32be(disputeNonce),
    u32be(version),
    commitment,
    resume ? "0x01" : "0x00",
  ]);
}

function completionMessage(registryAddress: string, participant: string, key: bigint, version: number, commitment: string): string {
  return viemConcat([
    toUtf8Bytes(QORESIGN_PREFIX + COMPLETION_DOMAIN),
    u256be(EVM_CHAIN_ID),
    registryAddress,
    participant,
    u256be(key),
    u32be(version),
    commitment,
  ]);
}

async function deployFixture() {
  const [buyer, supplier, logistics, outsider] = await ethers.getSigners();
  const mock = await ethers.deployContract("PqcVerifierMock");
  const verifier = await ethers.deployContract("PqcVerifier", [await mock.getAddress(), await mock.getAddress()]);
  const registry = await ethers.deployContract("CoordinationRegistry", [await verifier.getAddress()]);
  const registryAddress = await registry.getAddress();

  // Register keys + authorize the standard signatures in the mock BEFORE the
  // fixture snapshot is taken, so every test starts from the same state.
  await mock.setKey(buyer.address, DUMMY_PUBKEY, true);
  await mock.setKey(supplier.address, DUMMY_PUBKEY, true);
  await mock.setKey(logistics.address, DUMMY_PUBKEY, true);
  const C1 = zeroPadValue("0x1234", 32);
  const C2 = zeroPadValue("0x5678", 32);
  for (const [who, sig] of [
    [buyer.address, "0x0101"], [supplier.address, "0x0202"], [logistics.address, "0x0303"],
  ] as const) {
    // Agreement 1 (created by most tests) — approval signatures for v1 and v2.
    await mock.setValid(DUMMY_PUBKEY, sig, await approvalMessage(registryAddress, who, 1n, 1, C1), true);
    await mock.setValid(DUMMY_PUBKEY, sig.slice(0, 4) + "02", await approvalMessage(registryAddress, who, 1n, 2, C2), true);
  }
  return { mock, verifier, registry, registryAddress, buyer, supplier, logistics, outsider, C1, C2 };
}

describe("CoordinationRegistry", function () {
  const C1 = zeroPadValue("0x1234", 32);
  const C2 = zeroPadValue("0x5678", 32);

  async function setup() {
    return networkHelpers.loadFixture(deployFixture);
  }

  /** Create agreement 1 with C1 and collect all three v1 approvals (→ Active). */
  async function createAndActivate() {
    const f = await setup();
    await f.registry.connect(f.buyer).createAgreement("QC-POC-001", [f.buyer.address, f.supplier.address, f.logistics.address], f.C1);
    await f.registry.connect(f.buyer).approve(1, 1, "0x0101");
    await f.registry.connect(f.supplier).approve(1, 1, "0x0202");
    await f.registry.connect(f.logistics).approve(1, 1, "0x0303");
    return f;
  }

  // ------------------------------------------------------------- creation

  it("creates an agreement in Draft with version 1 commitment", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await expect(
      registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1),
    ).to.emit(registry, "AgreementCreated");
    const a = await registry.getAgreement(1);
    expect(a.agreementId).to.equal("QC-POC-001");
    expect(a.currentVersion).to.equal(1n);
    expect(a.state).to.equal(0n); // Draft
    expect(a.currentCommitment).to.equal(C1);
  });

  it("rejects creation by a non-participant", async function () {
    const { registry, buyer, supplier, logistics, outsider } = await setup();
    await expect(
      registry.connect(outsider).createAgreement("X", [buyer.address, supplier.address, logistics.address], C1),
    ).to.be.revertedWithCustomError(registry, "NotParticipant");
  });

  it("rejects zero-address participants", async function () {
    const { registry, buyer, supplier } = await setup();
    const zero = "0x0000000000000000000000000000000000000000";
    await expect(
      registry.connect(buyer).createAgreement("X", [zero, supplier.address, buyer.address], C1),
    ).to.be.revertedWithCustomError(registry, "BadParticipantCount");
    await expect(
      registry.connect(buyer).createAgreement("X", [buyer.address, zero, supplier.address], C1),
    ).to.be.revertedWithCustomError(registry, "BadParticipantCount");
  });

  it("rejects duplicate participants (2.5)", async function () {
    const { registry, buyer, supplier } = await setup();
    // [A, A, B]
    await expect(
      registry.connect(buyer).createAgreement("X", [buyer.address, buyer.address, supplier.address], C1),
    ).to.be.revertedWithCustomError(registry, "DuplicateParticipant");
    // [A, B, A]
    await expect(
      registry.connect(buyer).createAgreement("X", [buyer.address, supplier.address, buyer.address], C1),
    ).to.be.revertedWithCustomError(registry, "DuplicateParticipant");
    // [B, A, A]
    await expect(
      registry.connect(buyer).createAgreement("X", [supplier.address, buyer.address, buyer.address], C1),
    ).to.be.revertedWithCustomError(registry, "DuplicateParticipant");
    // all three identical
    await expect(
      registry.connect(buyer).createAgreement("X", [buyer.address, buyer.address, buyer.address], C1),
    ).to.be.revertedWithCustomError(registry, "DuplicateParticipant");
  });

  // ------------------------------------------------------------- approvals

  it("records a valid approval and moves Draft → PendingApprovals", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).approve(1, 1, "0x0101"))
      .to.emit(registry, "ApprovalRecorded")
      .withArgs(1n, 1n, buyer.address, C1);
    const a = await registry.getAgreement(1);
    expect(a.state).to.equal(1n); // PendingApprovals
    expect(await registry.hasApproved(1, buyer.address, 1)).to.equal(true);
  });

  it("rejects duplicate approvals", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await expect(registry.connect(buyer).approve(1, 1, "0x0101"))
      .to.be.revertedWithCustomError(registry, "AlreadyApproved");
  });

  it("rejects a signature that does not verify", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).approve(1, 1, "0xdeadbeef"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("rejects a signature made for another participant (cannot approve for someone else)", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    // buyer sends supplier's signature — the message binds buyer (msg.sender),
    // so the mock has no entry for (supplier sig over buyer-bound message).
    await expect(registry.connect(buyer).approve(1, 1, "0x0202"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("rejects approvals by non-participants", async function () {
    const { registry, buyer, supplier, logistics, outsider } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(outsider).approve(1, 1, "0x0f0f"))
      .to.be.revertedWithCustomError(registry, "NotParticipant");
  });

  it("activates after all three approvals", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).approve(1, 1, "0x0101")).to.not.emit(registry, "AgreementActivated");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await expect(registry.connect(logistics).approve(1, 1, "0x0303"))
      .to.emit(registry, "AgreementActivated").withArgs(1n, 1n);
    const a = await registry.getAgreement(1);
    expect(a.state).to.equal(2n); // Active
  });

  // ------------------------------------------ approval replay protection (2.2)

  it("an approval signature cannot approve a different agreement with the same commitment", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    // Agreement 1 approved normally.
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    // Agreement 2: SAME commitment C1, same participants — the v1-of-agreement-1
    // signature must NOT approve agreement 2 (message binds the agreement key).
    await registry.connect(buyer).createAgreement("QC-POC-002", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).approve(2, 1, "0x0101"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("an approval signature for version 1 cannot approve version 2 after an amendment", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    await registry.connect(buyer).amendAgreement(1, C2);
    // Same commitment would not help either — the version is bound. Here the
    // v1 signature is replayed against v2 (whose commitment differs anyway).
    await expect(registry.connect(buyer).approve(1, 2, "0x0101"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("an approval signature cannot be replayed against another registry deployment", async function () {
    const { registry, mock, buyer, supplier, logistics, C1 } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    // A SECOND registry deployment (same verifier/mock, different address).
    const registry2 = await ethers.deployContract("CoordinationRegistry", [await (await ethers.deployContract("PqcVerifier", [await mock.getAddress(), await mock.getAddress()])).getAddress()]);
    const r2 = await registry2.getAddress();
    await registry2.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    // The signature is valid for registry 1's message only.
    await expect(registry2.connect(buyer).approve(1, 1, "0x0101"))
      .to.be.revertedWithCustomError(registry2, "SignatureInvalid");
    void r2;
  });

  it("an approval signature bound to another EVM chain id is rejected", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    // Signature made over a message with a DIFFERENT EVM chain id (e.g. 9800,
    // Diana's, while the local testnet runs 31337): must be rejected.
    const otherChain = viemConcat([
      toUtf8Bytes(QORESIGN_PREFIX + DOMAIN),
      u256be(9800n),
      registryAddress,
      buyer.address,
      u256be(1n),
      u32be(1),
      C1,
    ]);
    await mock.setValid(DUMMY_PUBKEY, "0x0e01", otherChain, true);
    await expect(registry.connect(buyer).approve(1, 1, "0x0e01"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  // ----------------------------------------------------- amendment

  // ----------------------------------------------------- amendment

  it("amendment creates a new version and invalidates old approvals", async function () {
    const f = await createAndActivate();
    await expect(f.registry.connect(f.buyer).amendAgreement(1, C2))
      .to.emit(f.registry, "AgreementAmended").withArgs(1n, 1n, 2n, C2);
    const a = await f.registry.getAgreement(1);
    expect(a.currentVersion).to.equal(2n);
    expect(a.currentCommitment).to.equal(C2);
    expect(a.state).to.equal(1n); // PendingApprovals
    // Old approvals are gone: v2 needs fresh approvals.
    expect(await f.registry.hasApproved(1, f.buyer.address, 2)).to.equal(false);
    // Old-version approval cannot be re-recorded against the new version.
    await expect(f.registry.connect(f.buyer).approve(1, 1, "0x0101"))
      .to.be.revertedWithCustomError(f.registry, "VersionMismatch");
  });

  it("old-version signature does not approve the new version", async function () {
    const f = await createAndActivate();
    await f.registry.connect(f.buyer).amendAgreement(1, C2);
    await expect(f.registry.connect(f.buyer).approve(1, 2, "0x0101"))
      .to.be.revertedWithCustomError(f.registry, "SignatureInvalid");
  });

  // ------------------------------------------------------------- disputes

  it("opens a dispute from Active and requires a reason", async function () {
    const f = await createAndActivate();
    await expect(f.registry.connect(f.buyer).openDispute(1, ""))
      .to.be.revertedWithCustomError(f.registry, "EmptyReason");
    await expect(f.registry.connect(f.buyer).openDispute(1, "quantity-shortfall-8"))
      .to.emit(f.registry, "DisputeOpened").withArgs(1n, 1n, "quantity-shortfall-8");
    const a = await f.registry.getAgreement(1);
    expect(a.state).to.equal(3n); // Disputed
    expect(await f.registry.disputeNonce(1)).to.equal(1n);
  });

  it("increments the dispute nonce on every new dispute (2.3)", async function () {
    const f = await createAndActivate();
    expect(await f.registry.disputeNonce(1)).to.equal(0n);
    await f.registry.connect(f.buyer).openDispute(1, "first");
    expect(await f.registry.disputeNonce(1)).to.equal(1n);
  });

  it("rejects dispute operations by non-participants", async function () {
    const { registry, buyer, supplier, logistics, outsider } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(outsider).openDispute(1, "x"))
      .to.be.revertedWithCustomError(registry, "NotParticipant");
  });

  it("resolves a dispute only with unanimous valid resolution signatures", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    await registry.connect(buyer).openDispute(1, "quantity-shortfall-8");

    // Resolution signatures for dispute nonce 1, version 1, commitment C1.
    const r = (who: string, resume: boolean) =>
      resolutionMessage(registryAddress, who, 1n, 1, 1, C1, resume);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r(buyer.address, true), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r(supplier.address, true), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r(logistics.address, true), true);

    // One missing/invalid signature must still fail (unanimity required).
    await expect(registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0xdeadbeef"]))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");

    // Unanimous valid signatures resolve the dispute back to Active.
    await expect(registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0x0b03"]))
      .to.emit(registry, "DisputeResolved").withArgs(1n, 1n, true);
    const a = await registry.getAgreement(1);
    expect(a.state).to.equal(2n); // Active
    expect(a.disputeReason).to.equal("");
  });

  it("a dispute-1 resolution signature cannot resolve dispute 2 (nonce binding, 2.3)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");

    // Dispute 1: resolved with resume=true.
    const r1 = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r1(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r1(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r1(logistics.address), true);
    await registry.connect(buyer).openDispute(1, "first");
    await registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0x0b03"]);

    // Dispute 2 (nonce 2): the DISPUTE-1 signatures must be rejected.
    await registry.connect(buyer).openDispute(1, "second");
    expect(await registry.disputeNonce(1)).to.equal(2n);
    await expect(registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0x0b03"]))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("a resolution signature for one choice cannot be reused for the opposite choice (2.3)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    await registry.connect(buyer).openDispute(1, "disagreement");
    // Signatures for resume=FALSE…
    const rFalse = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, false);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", rFalse(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", rFalse(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", rFalse(logistics.address), true);
    // …submitted for resume=TRUE must fail.
    await expect(registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0x0b03"]))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("each dispute instance can be resolved at most once (2.3)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    const r = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, false);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r(logistics.address), true);
    await registry.connect(buyer).openDispute(1, "renegotiate");
    await registry.connect(buyer).resolveDispute(1, false, ["0x0b01", "0x0b02", "0x0b03"]);
    // State stays Disputed (renegotiation) — but the same resolution cannot be
    // submitted again.
    await expect(registry.connect(buyer).resolveDispute(1, false, ["0x0b01", "0x0b02", "0x0b03"]))
      .to.be.revertedWithCustomError(registry, "DisputeAlreadyResolved");
  });

  it("a resolution signature bound to another registry is rejected (2.3)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    await registry.connect(buyer).openDispute(1, "cross-registry");
    // Signature over a message naming a DIFFERENT registry address.
    const other = viemConcat([
      toUtf8Bytes(QORESIGN_PREFIX + RESOLUTION_DOMAIN),
      u256be(EVM_CHAIN_ID),
      "0x2222222222222222222222222222222222222222",
      buyer.address,
      u256be(1n), u32be(1), u32be(1), C1, "0x01",
    ]);
    await mock.setValid(DUMMY_PUBKEY, "0x0b09", other, true);
    await expect(registry.connect(buyer).resolveDispute(1, true, ["0x0b09", "0x0b09", "0x0b09"]))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
    void mock;
  });

  // --------------------------------------------- dispute semantics (2.4)

  it("dispute from Active + resume=true restores Active", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    await registry.connect(buyer).openDispute(1, "pause");
    const r = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r(logistics.address), true);
    await registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0x0b03"]);
    expect((await registry.getAgreement(1)).state).to.equal(2n); // Active
  });

  it("dispute from Active + renegotiate keeps Disputed, then amendment works (2.4)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    await registry.connect(buyer).openDispute(1, "renegotiate");
    const r = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, false);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r(logistics.address), true);
    await registry.connect(buyer).resolveDispute(1, false, ["0x0b01", "0x0b02", "0x0b03"]);
    // Still Disputed — renegotiation pending.
    expect((await registry.getAgreement(1)).state).to.equal(3n);
    // Amendment (the renegotiation path) works from Disputed → PendingApprovals v2.
    await registry.connect(buyer).amendAgreement(1, C2);
    const a = await registry.getAgreement(1);
    expect(a.state).to.equal(1n);
    expect(a.currentVersion).to.equal(2n);
    // Old approvals do not carry over: fresh v2 approvals activate (v2 sig ids).
    await registry.connect(buyer).approve(1, 2, "0x0102");
    await registry.connect(supplier).approve(1, 2, "0x0202");
    await registry.connect(logistics).approve(1, 2, "0x0302");
    expect((await registry.getAgreement(1)).state).to.equal(2n); // Active
  });

  it("dispute from PendingApprovals + resume=true returns to PendingApprovals, NOT Active (2.4)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101"); // only one approval
    await registry.connect(buyer).openDispute(1, "while-pending");
    const r = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r(logistics.address), true);
    await registry.connect(buyer).resolveDispute(1, true, ["0x0b01", "0x0b02", "0x0b03"]);
    // Must be back in PendingApprovals (the pre-dispute state), never Active.
    expect((await registry.getAgreement(1)).state).to.equal(1n);
  });

  it("dispute from PendingApprovals + renegotiate → amendment → fresh approvals", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(buyer).openDispute(1, "renegotiate-early");
    const r = (who: string) => resolutionMessage(registryAddress, who, 1n, 1, 1, C1, false);
    await mock.setValid(DUMMY_PUBKEY, "0x0b01", r(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b02", r(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0b03", r(logistics.address), true);
    await registry.connect(buyer).resolveDispute(1, false, ["0x0b01", "0x0b02", "0x0b03"]);
    await registry.connect(buyer).amendAgreement(1, C2);
    // All three must approve v2; old partial approvals don't count (v2 sig ids).
    await registry.connect(buyer).approve(1, 2, "0x0102");
    await registry.connect(supplier).approve(1, 2, "0x0202");
    expect((await registry.getAgreement(1)).state).to.equal(1n); // not yet Active
    await registry.connect(logistics).approve(1, 2, "0x0302");
    expect((await registry.getAgreement(1)).state).to.equal(2n); // Active
  });

  it("invalid dispute transitions revert cleanly", async function () {
    const f = await createAndActivate();
    // resolveDispute with no dispute open
    await expect(f.registry.connect(f.buyer).resolveDispute(1, true, ["0x00", "0x00", "0x00"]))
      .to.be.revertedWithCustomError(f.registry, "WrongState");
    // openDispute while already Disputed
    await f.registry.connect(f.buyer).openDispute(1, "d1");
    await expect(f.registry.connect(f.buyer).openDispute(1, "d2"))
      .to.be.revertedWithCustomError(f.registry, "WrongState");
    // amend from Draft is not allowed
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("X", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).amendAgreement(1, C2))
      .to.be.revertedWithCustomError(registry, "WrongState");
  });

  // ------------------------------------- version-scoped completion (2.1)

  it("completes after all participants confirm the same version", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");

    const c = (who: string) => completionMessage(registryAddress, who, 1n, 1, C1);
    await mock.setValid(DUMMY_PUBKEY, "0x0a01", c(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0a02", c(supplier.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0a03", c(logistics.address), true);

    await expect(registry.connect(buyer).confirmCompletion(1, "0x0a01"))
      .to.emit(registry, "CompletionConfirmed").withArgs(1n, 1n, buyer.address);
    expect(await registry.completionConfirmations(1, 1)).to.equal(1n);
    await registry.connect(supplier).confirmCompletion(1, "0x0a02");
    await expect(registry.connect(logistics).confirmCompletion(1, "0x0a03"))
      .to.emit(registry, "AgreementCompleted").withArgs(1n, 1n);
    const a = await registry.getAgreement(1);
    expect(a.state).to.equal(4n); // Completed
  });

  it("v1 confirmations do not count toward v2: 2×v1 + 1×v2 must NOT complete (2.1)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");

    // buyer + supplier confirm v1.
    const c1 = (who: string) => completionMessage(registryAddress, who, 1n, 1, C1);
    await mock.setValid(DUMMY_PUBKEY, "0x0a01", c1(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0a02", c1(supplier.address), true);
    await registry.connect(buyer).confirmCompletion(1, "0x0a01");
    await registry.connect(supplier).confirmCompletion(1, "0x0a02");
    expect(await registry.completionConfirmations(1, 1)).to.equal(2n);

    // Amend to v2; all three approve v2 → Active (v2 sig ids).
    await registry.connect(buyer).amendAgreement(1, C2);
    await registry.connect(buyer).approve(1, 2, "0x0102");
    await registry.connect(supplier).approve(1, 2, "0x0202");
    await registry.connect(logistics).approve(1, 2, "0x0302");

    // Only logistics confirms v2 → 1 confirmation for v2. The stale v1
    // confirmations must NOT complete the agreement.
    const c2 = (who: string) => completionMessage(registryAddress, who, 1n, 2, C2);
    await mock.setValid(DUMMY_PUBKEY, "0x0a03", c2(logistics.address), true);
    await registry.connect(logistics).confirmCompletion(1, "0x0a03");
    expect(await registry.completionConfirmations(1, 2)).to.equal(1n);
    expect((await registry.getAgreement(1)).state).to.equal(2n); // still Active

    // v2 completes only after the other two confirm v2 (their v2 messages need
    // their own mock entries — the v1 sig ids are bound to v1 messages).
    await mock.setValid(DUMMY_PUBKEY, "0x0a04", c2(buyer.address), true);
    await mock.setValid(DUMMY_PUBKEY, "0x0a05", c2(supplier.address), true);
    await registry.connect(buyer).confirmCompletion(1, "0x0a04");
    await expect(registry.connect(supplier).confirmCompletion(1, "0x0a05"))
      .to.emit(registry, "AgreementCompleted").withArgs(1n, 2n);
    expect((await registry.getAgreement(1)).state).to.equal(4n); // Completed
  });

  it("a stale v1 completion signature is rejected for v2 (2.1)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    const c1 = (who: string) => completionMessage(registryAddress, who, 1n, 1, C1);
    await mock.setValid(DUMMY_PUBKEY, "0x0a01", c1(buyer.address), true);
    await registry.connect(buyer).confirmCompletion(1, "0x0a01");
    await registry.connect(buyer).amendAgreement(1, C2);
    await registry.connect(buyer).approve(1, 2, "0x0102");
    await registry.connect(supplier).approve(1, 2, "0x0202");
    await registry.connect(logistics).approve(1, 2, "0x0302");
    // The v1 confirmation signature replayed for v2 must fail verification.
    await expect(registry.connect(buyer).confirmCompletion(1, "0x0a01"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("duplicate completion confirmation cannot increment the counter twice (2.1)", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    const c1 = (who: string) => completionMessage(registryAddress, who, 1n, 1, C1);
    await mock.setValid(DUMMY_PUBKEY, "0x0a01", c1(buyer.address), true);
    await registry.connect(buyer).confirmCompletion(1, "0x0a01");
    await expect(registry.connect(buyer).confirmCompletion(1, "0x0a01"))
      .to.be.revertedWithCustomError(registry, "AlreadyConfirmed");
    expect(await registry.completionConfirmations(1, 1)).to.equal(1n);
  });

  it("rejects completion confirmation from a non-participant", async function () {
    const { registry, mock, buyer, supplier, logistics, outsider } = await setup();
    const registryAddress = await registry.getAddress();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await registry.connect(buyer).approve(1, 1, "0x0101");
    await registry.connect(supplier).approve(1, 1, "0x0202");
    await registry.connect(logistics).approve(1, 1, "0x0303");
    const cOutsider = completionMessage(registryAddress, outsider.address, 1n, 1, C1);
    await mock.setKey(outsider.address, DUMMY_PUBKEY, true);
    await mock.setValid(DUMMY_PUBKEY, "0x0a04", cOutsider, true);
    await expect(registry.connect(outsider).confirmCompletion(1, "0x0a04"))
      .to.be.revertedWithCustomError(registry, "NotParticipant");
  });

  it("completion requires Active state", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).confirmCompletion(1, "0x0a01"))
      .to.be.revertedWithCustomError(registry, "WrongState");
  });

  // ------------------------------------------------- possession requirement

  it("requires possessionProven on the registered key", async function () {
    const { registry, mock, buyer, supplier, logistics } = await setup();
    // Re-register buyer's key WITHOUT possession proof.
    await mock.setKey(buyer.address, DUMMY_PUBKEY, false);
    await registry.connect(buyer).createAgreement("QC-POC-001", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).approve(1, 1, "0x0101"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });

  it("rejects approvals against an unregistered key", async function () {
    const { registry, buyer, supplier, logistics } = await setup();
    await registry.connect(buyer).createAgreement("X", [buyer.address, supplier.address, logistics.address], C1);
    await expect(registry.connect(buyer).approve(1, 1, "0xabcd"))
      .to.be.revertedWithCustomError(registry, "SignatureInvalid");
  });
});
