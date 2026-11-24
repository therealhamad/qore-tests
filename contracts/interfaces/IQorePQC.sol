// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

/// @notice Exact interfaces of QoreChain's PQC precompiles, as documented in
///         qorechain-core docs/EVM_PRECOMPILES.md and verified live on Diana.
///         pqcVerify  : 0x0000000000000000000000000000000000000A01
///         pqcKeyStatus: 0x0000000000000000000000000000000000000A02
interface IQorePQC {
    /// @notice Verify an ML-DSA-87 (FIPS 204) signature.
    ///         `message` is the signed bytes, verified as given (no prehash,
    ///         empty context). Returns false (never reverts) on any mismatch,
    ///         wrong sizes, or undecodable calldata.
    function pqcVerify(
        bytes calldata pubkey,
        bytes calldata signature,
        bytes calldata message
    ) external view returns (bool valid);

    /// @notice The ML-DSA key registered for `account` (its `qor1` form is the
    ///         same 20 bytes). `possessionProven` is true only when the current
    ///         key was proven by a proof of possession at registration.
    function pqcKeyStatus(
        address account
    )
        external
        view
        returns (
            bool registered,
            uint8 algorithmId,
            bytes memory pubkey,
            bool possessionProven
        );
}
