// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.28;

/// @title WindowTarget
/// @notice Minimal contract used to prove the EVM authorization window works:
///         a participant opens a window whose allowedTargets includes this
///         contract, then sends a real EVM transaction here. Also used as the
///         *unauthorized* target in negative tests (a second, distinct address
///         outside the window's allowlist).
contract WindowTarget {
    event Ping(address indexed sender, uint256 value, string note);
    mapping(address => uint256) public pings;

    function ping(string calldata note) external payable returns (uint256) {
        pings[msg.sender] += 1;
        emit Ping(msg.sender, msg.value, note);
        return pings[msg.sender];
    }
}
