// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IVerificationRegistry
/// @notice Verifier attestations keyed by runtime code hash. Anyone can attest; each wallet chooses whose
///         attestations count.
interface IVerificationRegistry {
    /// @dev `None` is the empty value. `FullMatch` / `PartialMatch` are stored. `Mismatch` is only emitted.
    ///      `Flagged` is a deliberate veto by the verifier.
    enum Verdict {
        None,
        FullMatch,
        PartialMatch,
        Mismatch,
        Flagged
    }

    struct MatchRecord {
        Verdict verdict; // FullMatch or PartialMatch only
        uint8 flags; // code properties reported by the verifier (see FLAG_* constants)
        uint40 timestamp;
        bytes32 sourceHash; // keccak256 of the Solidity metadata.json the code was matched against
    }

    event Attested(
        bytes32 indexed codeHash,
        address indexed verifier,
        address indexed subject,
        Verdict verdict,
        uint8 flags,
        bytes32 sourceHash,
        string uri
    );
    event Cleared(bytes32 indexed codeHash, address indexed verifier);

    /// @notice `subject.codehash` differs from the attested hash (rule R1).
    error CodeHashMismatch(address subject, bytes32 attested, bytes32 actual);
    /// @notice `Verdict.None` cannot be attested.
    error InvalidVerdict();

    function attest(
        bytes32 codeHash,
        address subject,
        bytes32 sourceHash,
        Verdict verdict,
        uint8 flags,
        string calldata uri
    ) external;

    function clear(bytes32 codeHash) external;

    function matchOf(bytes32 codeHash, address verifier) external view returns (MatchRecord memory);

    function isFlagged(bytes32 codeHash, address verifier) external view returns (bool);
}
