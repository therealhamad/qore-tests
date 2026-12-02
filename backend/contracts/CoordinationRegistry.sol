// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {PqcVerifier} from "./PqcVerifier.sol";

/**
 * @title CoordinationRegistry
 * @notice Multi-party agreement coordination on QoreChain Diana, where every
 *         approval is an individual ML-DSA-87 (FIPS 204) signature verified
 *         on-chain through the pqcVerify precompile (0x0A01) against the key
 *         the chain holds for the approver (pqcKeyStatus, 0x0A02).
 *
 * Lifecycle:
 *   DRAFT → PENDING_APPROVALS → ACTIVE → COMPLETED
 *              |                     |
 *              +--------→ DISPUTED ←-+
 *
 * Dispute semantics (deliberate, see openDispute/resolveDispute):
 *  - A dispute may be opened from PendingApprovals or Active; the previous
 *    state is remembered (stateBeforeDispute).
 *  - Resolution is unanimous and nonce-bound: every participant signs the
 *    CURRENT dispute instance (nonce, version, commitment, choice).
 *    resumeActive=true restores the pre-dispute state (Active OR
 *    PendingApprovals — never a state the agreement was not in).
 *    resumeActive=false means "renegotiate": the agreement STAYS Disputed and
 *    the renegotiation path is amendAgreement (allowed from Disputed), which
 *    creates a new version requiring fresh approvals from every participant.
 *    Each dispute instance can be resolved at most once.
 *
 * Rules enforced:
 *  - Approvals are bound to (agreementKey, version, commitment); an amendment
 *    invalidates all previous approvals because the version (and usually the
 *    commitment) changes.
 *  - Every signature binds: domain, EVM block.chainid, this contract's
 *    address, the signer's own address, and the agreement context (key /
 *    version / nonce / commitment). Signatures cannot be replayed to another
 *    agreement, version, dispute instance, registry deployment or chain.
 *  - Completion confirmations are counted PER VERSION: a version completes
 *    only when every participant has confirmed THAT version. Confirmations of
 *    an earlier version never count toward a later one.
 *  - Participants must be three distinct non-zero addresses.
 *  - Only registered, possession-proven ML-DSA keys are accepted (enforced by
 *    PqcVerifier via pqcKeyStatus).
 *  - No documents or confidential data are stored on-chain: only commitments
 *    (SHAKE-256 digests computed off-chain; see docs/SECURITY.md for the trust
 *    boundary) and short ASCII reason tags.
 */
contract CoordinationRegistry {
    // ---------------------------------------------------------------- state

    enum State {
        Draft,
        PendingApprovals,
        Active,
        Disputed,
        Completed
    }

    struct Version {
        bytes32 commitment; // SHAKE-256(canonical terms), computed off-chain
        uint32 approvals; // count of approvals for this version
        bool exists;
    }

    struct Agreement {
        string agreementId; // human identifier, e.g. "QC-POC-001"
        address[] participants;
        mapping(address => bool) isParticipant;
        uint32 currentVersion;
        State state;
        uint64 createdAt;
        string disputeReason; // short ASCII tag, not confidential data
        /// Dispute instance counter; incremented by openDispute. Resolution
        /// signatures must be made over the CURRENT nonce.
        uint32 disputeNonce;
        /// The dispute instance that has already been resolved (each dispute
        /// is resolvable exactly once).
        uint32 resolvedDisputeNonce;
        /// State to restore on resumeActive=true (valid while Disputed).
        State stateBeforeDispute;
        mapping(uint32 => Version) versions;
        // participant => version => approved
        mapping(address => mapping(uint32 => bool)) approved;
        // participant => version => confirmed completion
        mapping(address => mapping(uint32 => bool)) confirmed;
        /// Per-version completion-confirmation counter. A version completes
        /// only when ITS counter reaches the participant count; confirmations
        /// of earlier versions never count toward a later version.
        mapping(uint32 => uint32) completionConfirmations;
        bool exists;
    }

    uint256 public nextAgreementId = 1;

    mapping(uint256 => Agreement) private _agreements;

    PqcVerifier public immutable pqcVerifier;

    // --------------------------------------------------------------- events

    event AgreementCreated(
        uint256 indexed agreementKey,
        string agreementId,
        bytes32 commitment,
        uint32 version,
        address[] participants
    );
    event ApprovalRecorded(
        uint256 indexed agreementKey,
        uint32 indexed version,
        address indexed participant,
        bytes32 commitment
    );
    event AgreementActivated(uint256 indexed agreementKey, uint32 version);
    event AgreementAmended(
        uint256 indexed agreementKey,
        uint32 fromVersion,
        uint32 toVersion,
        bytes32 newCommitment
    );
    event DisputeOpened(uint256 indexed agreementKey, uint32 disputeNonce, string reason);
    event DisputeResolved(uint256 indexed agreementKey, uint32 disputeNonce, bool resumedActive);
    event CompletionConfirmed(
        uint256 indexed agreementKey,
        uint32 indexed version,
        address indexed participant
    );
    event AgreementCompleted(uint256 indexed agreementKey, uint32 version);

    // --------------------------------------------------------------- errors

    error NotParticipant();
    error AlreadyParticipant();
    error BadParticipantCount();
    error DuplicateParticipant();
    error AgreementNotFound();
    error VersionNotFound();
    error VersionMismatch();
    error WrongState(State expected, State actual);
    error AlreadyApproved();
    error AlreadyConfirmed();
    error NoOpenDispute();
    error DisputeAlreadyResolved();
    error SignatureInvalid();
    error NotAuthorized();
    error EmptyReason();

    // ----------------------------------------------------------- constructor

    constructor(PqcVerifier verifier) {
        pqcVerifier = verifier;
    }

    // ------------------------------------------------------------- modifiers

    modifier agreementExists(uint256 agreementKey) {
        if (!_agreements[agreementKey].exists) revert AgreementNotFound();
        _;
    }

    modifier onlyParticipant(uint256 agreementKey) {
        if (!_agreements[agreementKey].isParticipant[msg.sender]) {
            revert NotParticipant();
        }
        _;
    }

    // ----------------------------------------------------------- commitment

    /**
     * @notice The exact message a participant must ML-DSA-87-sign to approve
     *         version `version` of agreement `agreementKey`.
     * @dev Domain-separated and replay-bound: the message binds the EVM chain
     *      id, this contract's address, the participant's own address, the
     *      agreement key, the version and that version's commitment. The same
     *      signature therefore cannot approve another agreement, another
     *      version, another registry deployment or another chain.
     *      Off-chain signers MUST build the identical bytes
     *      (see src/agreements/commitments.ts).
     */
    function approvalMessage(
        uint256 agreementKey,
        uint32 version,
        address participant
    ) public view returns (bytes memory) {
        Agreement storage a = _agreements[agreementKey];
        if (!a.exists) revert AgreementNotFound();
        Version storage v = a.versions[version];
        if (!v.exists) revert VersionNotFound();
        return _framed(
            abi.encodePacked(
                _DOMAIN,
                block.chainid, // uint256 → 32 bytes big-endian (packed)
                address(this),
                participant,
                agreementKey, // uint256 → 32 bytes big-endian (packed)
                version, // uint32 → 4 bytes big-endian (packed)
                v.commitment
            )
        );
    }

    /**
     * @notice The exact message a participant must ML-DSA-87-sign to vote on
     *         resolving the CURRENT dispute of `agreementKey`.
     * @dev Binds the dispute nonce (incremented by openDispute), the current
     *      version and its commitment, so signatures from an earlier dispute
     *      instance or version can never resolve a later one.
     */
    function resolutionMessage(
        uint256 agreementKey,
        address participant,
        bool resumeActive
    ) public view returns (bytes memory) {
        Agreement storage a = _agreements[agreementKey];
        if (!a.exists) revert AgreementNotFound();
        return _framed(
            abi.encodePacked(
                _RESOLUTION_DOMAIN,
                block.chainid,
                address(this),
                participant,
                agreementKey,
                a.disputeNonce, // uint32 → 4 bytes big-endian (packed)
                a.currentVersion, // uint32 → 4 bytes big-endian (packed)
                a.versions[a.currentVersion].commitment,
                resumeActive ? uint8(1) : uint8(0)
            )
        );
    }

    /**
     * @notice The exact message a participant must ML-DSA-87-sign to confirm
     *         completion of the CURRENT version of `agreementKey`.
     */
    function completionMessage(
        uint256 agreementKey,
        address participant
    ) public view returns (bytes memory) {
        Agreement storage a = _agreements[agreementKey];
        if (!a.exists) revert AgreementNotFound();
        return _framed(
            abi.encodePacked(
                _COMPLETION_DOMAIN,
                block.chainid,
                address(this),
                participant,
                agreementKey,
                a.currentVersion,
                a.versions[a.currentVersion].commitment
            )
        );
    }

    // ---------------------------------------------------------- mutations

    /**
     * @notice Create an agreement in DRAFT with its version-1 commitment.
     *         Caller must be one of the participants (the buyer in the POC).
     *         Participants must be three DISTINCT non-zero addresses: a
     *         duplicate would make the agreement wait for an approval that
     *         cannot be supplied independently.
     */
    function createAgreement(
        string calldata agreementId,
        address[3] calldata participants_,
        bytes32 commitment
    ) external returns (uint256 agreementKey) {
        if (participants_[0] == address(0) || participants_[1] == address(0) || participants_[2] == address(0)) {
            revert BadParticipantCount();
        }
        if (
            participants_[0] == participants_[1] ||
            participants_[0] == participants_[2] ||
            participants_[1] == participants_[2]
        ) {
            revert DuplicateParticipant();
        }
        bool senderIsParticipant = false;
        for (uint256 i = 0; i < 3; i++) {
            if (participants_[i] == msg.sender) senderIsParticipant = true;
        }
        if (!senderIsParticipant) revert NotParticipant();

        agreementKey = nextAgreementId++;
        Agreement storage a = _agreements[agreementKey];
        a.exists = true;
        a.agreementId = agreementId;
        a.state = State.Draft;
        a.createdAt = uint64(block.timestamp);
        a.currentVersion = 1;
        for (uint256 i = 0; i < 3; i++) {
            a.participants.push(participants_[i]);
            a.isParticipant[participants_[i]] = true;
        }
        Version storage v = a.versions[1];
        v.commitment = commitment;
        v.exists = true;

        emit AgreementCreated(agreementKey, agreementId, commitment, 1, a.participants);
    }

    /**
     * @notice Record the caller's approval of version `version`, proven by an
     *         ML-DSA-87 signature over `approvalMessage(agreementKey, version,
     *         msg.sender)` — the signature binds the agreement key, the
     *         version and that version's commitment, so it cannot be replayed
     *         for another agreement, version or commitment.
     */
    function approve(
        uint256 agreementKey,
        uint32 version,
        bytes calldata signature
    ) external agreementExists(agreementKey) onlyParticipant(agreementKey) {
        Agreement storage a = _agreements[agreementKey];
        Version storage v = a.versions[version];
        if (!v.exists) revert VersionNotFound();
        if (version != a.currentVersion) revert VersionMismatch();
        if (a.state != State.Draft && a.state != State.PendingApprovals) {
            revert WrongState(State.PendingApprovals, a.state);
        }
        if (a.approved[msg.sender][version]) revert AlreadyApproved();

        bytes memory message = approvalMessage(agreementKey, version, msg.sender);
        if (!pqcVerifier.verifyFor(msg.sender, signature, message)) {
            revert SignatureInvalid();
        }

        a.approved[msg.sender][version] = true;
        v.approvals += 1;
        if (a.state == State.Draft) a.state = State.PendingApprovals;

        emit ApprovalRecorded(agreementKey, version, msg.sender, v.commitment);

        if (v.approvals == a.participants.length) {
            a.state = State.Active;
            emit AgreementActivated(agreementKey, version);
        }
    }

    /**
     * @notice Amend the agreement: a new version with a new commitment.
     *         Allowed from Active or Disputed (amendment is the renegotiation
     *         path out of a dispute resolved with resumeActive=false). The
     *         agreement returns to PendingApprovals; ALL participants must
     *         approve the new version — old approvals are bound to old
     *         versions and never carry over. Caller must be a participant.
     */
    function amendAgreement(
        uint256 agreementKey,
        bytes32 newCommitment
    )
        external
        agreementExists(agreementKey)
        onlyParticipant(agreementKey)
        returns (uint32 newVersion)
    {
        Agreement storage a = _agreements[agreementKey];
        if (a.state != State.Active && a.state != State.Disputed) {
            revert WrongState(State.Active, a.state);
        }
        newVersion = a.currentVersion + 1;
        a.currentVersion = newVersion;
        a.state = State.PendingApprovals;
        a.disputeReason = "";
        Version storage v = a.versions[newVersion];
        v.commitment = newCommitment;
        v.exists = true;

        emit AgreementAmended(agreementKey, newVersion - 1, newVersion, newCommitment);
    }

    /**
     * @notice Open a dispute. Any participant, from PendingApprovals or
     *         Active. Increments the dispute nonce: resolution signatures are
     *         only valid for the instance they were signed for.
     *         `reason` is a short ASCII tag (e.g. "quantity-shortfall-8");
     *         confidential detail stays off-chain.
     */
    function openDispute(
        uint256 agreementKey,
        string calldata reason
    ) external agreementExists(agreementKey) onlyParticipant(agreementKey) {
        Agreement storage a = _agreements[agreementKey];
        if (a.state != State.PendingApprovals && a.state != State.Active) {
            revert WrongState(State.Active, a.state);
        }
        if (bytes(reason).length == 0) revert EmptyReason();
        a.stateBeforeDispute = a.state;
        a.state = State.Disputed;
        a.disputeNonce += 1;
        a.disputeReason = reason;
        emit DisputeOpened(agreementKey, a.disputeNonce, reason);
    }

    /**
     * @notice Resolve the CURRENT dispute — only through an explicitly
     *         authorized, unanimous participant resolution: every participant
     *         must supply an ML-DSA-87 signature over
     *         `resolutionMessage(agreementKey, participant, resumeActive)`,
     *         which binds the current dispute nonce, version and commitment.
     *         The application cannot decide the outcome; the participants'
     *         signatures do. Each dispute instance resolves at most once.
     *
     * Semantics (deliberate):
     *  - resumeActive=true  → restore the state the agreement was in when the
     *    dispute was opened (Active OR PendingApprovals — never a state it was
     *    not in, so a dispute opened during approvals cannot be used to jump
     *    to Active and bypass them).
     *  - resumeActive=false → "renegotiate": the agreement STAYS Disputed;
     *    the way forward is amendAgreement (allowed from Disputed), which
     *    creates a new version requiring fresh approvals from everyone.
     *    (Moving to PendingApprovals here would deadlock: old approvals are
     *    still recorded, so approve() would revert AlreadyApproved while the
     *    agreement is not Active enough to amend or complete.)
     */
    function resolveDispute(
        uint256 agreementKey,
        bool resumeActive,
        bytes[3] calldata signatures
    ) external agreementExists(agreementKey) {
        Agreement storage a = _agreements[agreementKey];
        if (a.state != State.Disputed) revert WrongState(State.Disputed, a.state);
        if (a.resolvedDisputeNonce == a.disputeNonce) revert DisputeAlreadyResolved();
        if (signatures.length != a.participants.length) revert BadParticipantCount();

        for (uint256 i = 0; i < a.participants.length; i++) {
            address who = a.participants[i];
            bytes memory message = resolutionMessage(agreementKey, who, resumeActive);
            if (!pqcVerifier.verifyFor(who, signatures[i], message)) {
                revert SignatureInvalid();
            }
        }

        a.resolvedDisputeNonce = a.disputeNonce;
        if (resumeActive) {
            a.state = a.stateBeforeDispute;
        }
        // resumeActive=false: renegotiate — the agreement stays Disputed until
        // amendAgreement creates the renegotiated version.
        a.disputeReason = "";
        emit DisputeResolved(agreementKey, a.disputeNonce, resumeActive);
    }

    /**
     * @notice A participant confirms completion of the CURRENT version with an
     *         ML-DSA-87 signature over `completionMessage(agreementKey,
     *         msg.sender)`. The confirmation is counted for that version only:
     *         the agreement completes when the version's own counter reaches
     *         the participant count, so confirmations of an earlier version
     *         can never complete a later one.
     */
    function confirmCompletion(
        uint256 agreementKey,
        bytes calldata signature
    ) external agreementExists(agreementKey) onlyParticipant(agreementKey) {
        Agreement storage a = _agreements[agreementKey];
        uint32 v = a.currentVersion;
        if (a.state != State.Active) revert WrongState(State.Active, a.state);
        if (a.confirmed[msg.sender][v]) revert AlreadyConfirmed();

        bytes memory message = completionMessage(agreementKey, msg.sender);
        if (!pqcVerifier.verifyFor(msg.sender, signature, message)) {
            revert SignatureInvalid();
        }

        a.confirmed[msg.sender][v] = true;
        a.completionConfirmations[v] += 1;
        emit CompletionConfirmed(agreementKey, v, msg.sender);

        if (a.completionConfirmations[v] == a.participants.length) {
            a.state = State.Completed;
            emit AgreementCompleted(agreementKey, v);
        }
    }

    // --------------------------------------------------------------- reads

    function getAgreement(
        uint256 agreementKey
    )
        external
        view
        returns (
            string memory agreementId,
            address[] memory participants,
            uint32 currentVersion,
            State state,
            uint64 createdAt,
            string memory disputeReason,
            bytes32 currentCommitment,
            uint32 approvalCount
        )
    {
        Agreement storage a = _agreements[agreementKey];
        if (!a.exists) revert AgreementNotFound();
        Version storage v = a.versions[a.currentVersion];
        return (
            a.agreementId,
            a.participants,
            a.currentVersion,
            a.state,
            a.createdAt,
            a.disputeReason,
            v.commitment,
            v.approvals
        );
    }

    function hasApproved(
        uint256 agreementKey,
        address participant,
        uint32 version
    ) external view returns (bool) {
        return _agreements[agreementKey].approved[participant][version];
    }

    function hasConfirmed(
        uint256 agreementKey,
        address participant,
        uint32 version
    ) external view returns (bool) {
        return _agreements[agreementKey].confirmed[participant][version];
    }

    function versionCommitment(
        uint256 agreementKey,
        uint32 version
    ) external view returns (bytes32) {
        return _agreements[agreementKey].versions[version].commitment;
    }

    /// The current dispute instance counter for an agreement.
    function disputeNonce(uint256 agreementKey) external view returns (uint32) {
        return _agreements[agreementKey].disputeNonce;
    }

    /// How many participants have confirmed completion of `version`.
    function completionConfirmations(
        uint256 agreementKey,
        uint32 version
    ) external view returns (uint32) {
        return _agreements[agreementKey].completionConfirmations[version];
    }

    // -------------------------------------------------------------- domains

    // QoreSign's OFFICIAL arbitrary-message framing
    // (messagePqSignBytes: "qorechain-msg-v1|" || chainId || "|" || data),
    // so agreement signatures are format-compatible with QoreSign message
    // signing and any wallet implementing it.
    string private constant _QORESIGN_MSG_DOMAIN = "qorechain-msg-v1|";
    /// This contract verifies Diana signatures only (chain id is fixed).
    string private constant _CHAIN_ID = "qorechain-diana";

    /// Payload domain for approval signatures.
    string private constant _DOMAIN = "qorechain-coordination-poc:v1:commitment";
    /// Payload domain for dispute-resolution signatures.
    string private constant _RESOLUTION_DOMAIN =
        "qorechain-coordination-poc:v1:resolution";
    /// Payload domain for completion-confirmation signatures.
    string private constant _COMPLETION_DOMAIN =
        "qorechain-coordination-poc:v1:completion";

    /// QoreSign framing around a payload: "qorechain-msg-v1|" || chainId || "|" || payload
    function _framed(bytes memory payload) internal pure returns (bytes memory) {
        return abi.encodePacked(_QORESIGN_MSG_DOMAIN, _CHAIN_ID, "|", payload);
    }
}
