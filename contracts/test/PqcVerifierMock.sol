// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {IQorePQC} from "../interfaces/IQorePQC.sol";

/// @title PqcVerifierMock
/// @notice TEST-ONLY stand-in for the Diana PQC precompiles, for local Hardhat
///         unit tests of CoordinationRegistry. The local EVM has no QoreChain
///         precompiles, so this mock lets us test the registry's state machine,
///         authorization rules and message binding logic. It is NOT a
///         cryptographic implementation and every result it returns is
///         configured by the test. Real cryptographic verification is exercised
///         on Diana (see test/integration/pqc-precompile-diana.ts) — never
///         report mock results as precompile results.
contract PqcVerifierMock is IQorePQC {
    struct Key {
        bool registered;
        uint8 algorithmId;
        bytes pubkey;
        bool possessionProven;
    }

    mapping(address => Key) public keys;
    // keccak256(pubkey, signature, message) => valid
    mapping(bytes32 => bool) public validSignatures;

    function setKey(
        address who,
        bytes calldata pubkey,
        bool possessionProven
    ) external {
        keys[who] = Key(true, 1, pubkey, possessionProven);
    }

    function setValid(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message,
        bool valid
    ) external {
        validSignatures[keccak256(abi.encode(pubkey, signature, message))] = valid;
    }

    function pqcVerify(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message
    ) external view returns (bool) {
        return validSignatures[keccak256(abi.encode(pubkey, signature, message))];
    }

    function pqcKeyStatus(
        address account
    )
        external
        view
        returns (bool registered, uint8 algorithmId, bytes memory pubkey, bool possessionProven)
    {
        Key storage k = keys[account];
        return (k.registered, k.algorithmId, k.pubkey, k.possessionProven);
    }
}
