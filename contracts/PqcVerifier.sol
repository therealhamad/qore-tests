// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

import {IQorePQC} from "./interfaces/IQorePQC.sol";

/// @title PqcVerifier
/// @notice Minimal, audited-shape wrapper around QoreChain's PQC precompiles.
///         Verifies an ML-DSA-87 signature against the key the CHAIN holds for
///         an account — never a caller-supplied key — and only when that key's
///         possession was proven at registration.
///
///         The precompile addresses are constructor-injected: production
///         deployment passes Diana's fixed addresses (0x…0a01 / 0x…0a02);
///         local tests pass mock addresses. The addresses are immutables, so
///         the routing cannot be changed after deployment.
///
///         Security model (per qorechain-core EVM_PRECOMPILES.md): a registered
///         key is not proof the account holds its secret; anyone can register
///         someone else's public key for their own account. Requiring
///         `possessionProven` closes that hole.
contract PqcVerifier {
    /// ML-DSA-87 algorithm id in QoreChain's registry.
    uint8 public constant ML_DSA_87_ALGORITHM_ID = 1;
    /// ML-DSA-87 public key length (FIPS 204 / QoreChain spec).
    uint16 public constant ML_DSA_87_PUBKEY_LEN = 2592;
    /// ML-DSA-87 signature length.
    uint16 public constant ML_DSA_87_SIG_LEN = 4627;

    IQorePQC public immutable PQC_VERIFY;
    IQorePQC public immutable PQC_KEYSTATUS;

    constructor(IQorePQC verifyPrecompile, IQorePQC keyStatusPrecompile) {
        PQC_VERIFY = verifyPrecompile;
        PQC_KEYSTATUS = keyStatusPrecompile;
    }

    /// @notice True only for a valid ML-DSA-87 signature by `who` over
    ///         `message`, using the key registered for `who` on this chain,
    ///         and only if that key's possession was proven.
    function verifyFor(
        address who,
        bytes calldata signature,
        bytes calldata message
    ) external view returns (bool) {
        (bool registered, uint8 algo, bytes memory pub, bool proven) =
            PQC_KEYSTATUS.pqcKeyStatus(who);
        if (!registered || algo != ML_DSA_87_ALGORITHM_ID || !proven) {
            return false;
        }
        if (pub.length != ML_DSA_87_PUBKEY_LEN) return false;
        return PQC_VERIFY.pqcVerify(pub, signature, message);
    }

    /// @notice Stateless verification against an explicit key (no registry
    ///         lookup, no possession requirement). For tests and tooling.
    function verifyWithKey(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message
    ) external view returns (bool) {
        return PQC_VERIFY.pqcVerify(pubkey, signature, message);
    }

    /// @notice Registry view passthrough, for diagnostics and tests.
    function keyStatus(
        address who
    )
        external
        view
        returns (bool registered, uint8 algo, bytes memory pub, bool proven)
    {
        return PQC_KEYSTATUS.pqcKeyStatus(who);
    }
}
