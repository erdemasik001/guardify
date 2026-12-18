// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { IVerificationRegistry } from "./interfaces/IVerificationRegistry.sol";

/// @title VerificationRegistry
/// @notice A permissionless store of verifier attestations, keyed by runtime code hash.
/// @dev Rules (docs/architecture.md §4.1):
///      R1 code-bound: `subject.codehash` must equal the attested hash.
///      R2 matches are sticky: Full/PartialMatch are stored; Mismatch only emits an event.
///      R3 Flagged is a deliberate veto and is stored separately.
///      R4 a verifier can clear its own record and flag.
contract VerificationRegistry is IVerificationRegistry {
    /// @notice Runtime code contains a DELEGATECALL opcode (reported by the verifier).
    uint8 public constant FLAG_DELEGATECALL = 1 << 0;

    mapping(bytes32 codeHash => mapping(address verifier => MatchRecord)) private _matches;
    mapping(bytes32 codeHash => mapping(address verifier => bool)) private _flagged;

    /// @inheritdoc IVerificationRegistry
    function attest(
        bytes32 codeHash,
        address subject,
        bytes32 sourceHash,
        Verdict verdict,
        uint8 flags,
        string calldata uri
    ) external {
        if (verdict == Verdict.None) revert InvalidVerdict();
        bytes32 actual = subject.codehash;
        if (actual != codeHash) revert CodeHashMismatch(subject, codeHash, actual);

        if (verdict == Verdict.FullMatch || verdict == Verdict.PartialMatch) {
            _matches[codeHash][msg.sender] = MatchRecord({
                verdict: verdict,
                flags: flags,
                // forge-lint: disable-next-line(unsafe-typecast)
                timestamp: uint40(block.timestamp),
                sourceHash: sourceHash
            });
        } else if (verdict == Verdict.Flagged) {
            _flagged[codeHash][msg.sender] = true;
        }
        // Verdict.Mismatch: informational only, never overwrites a stored match (R2, threat T4).

        emit Attested(codeHash, msg.sender, subject, verdict, flags, sourceHash, uri);
    }

    /// @inheritdoc IVerificationRegistry
    function clear(bytes32 codeHash) external {
        delete _matches[codeHash][msg.sender];
        delete _flagged[codeHash][msg.sender];
        emit Cleared(codeHash, msg.sender);
    }

    /// @inheritdoc IVerificationRegistry
    function matchOf(bytes32 codeHash, address verifier) external view returns (MatchRecord memory) {
        return _matches[codeHash][verifier];
    }

    /// @inheritdoc IVerificationRegistry
    function isFlagged(bytes32 codeHash, address verifier) external view returns (bool) {
        return _flagged[codeHash][verifier];
    }
}
