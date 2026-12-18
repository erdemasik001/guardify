// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { IVerificationRegistry } from "../contracts/interfaces/IVerificationRegistry.sol";

/// @dev docs/test-matrix.md §1 (R1–R4).
contract VerificationRegistryTest is BaseTest {
    IVerificationRegistry.Verdict internal constant FULL = IVerificationRegistry.Verdict.FullMatch;
    IVerificationRegistry.Verdict internal constant PARTIAL = IVerificationRegistry.Verdict.PartialMatch;
    IVerificationRegistry.Verdict internal constant MISMATCH = IVerificationRegistry.Verdict.Mismatch;
    IVerificationRegistry.Verdict internal constant FLAGGED = IVerificationRegistry.Verdict.Flagged;

    bytes32 internal h;

    function setUp() public override {
        super.setUp();
        h = address(escrow).codehash;
    }

    // R1.1 + R.ev
    function test_R1_1_attestStoresRecordAndEmits() public {
        bytes32 src = keccak256("meta");
        vm.expectEmit(true, true, true, true, address(registry));
        emit IVerificationRegistry.Attested(h, v1, address(escrow), FULL, 0, src, "ipfs://x");
        vm.prank(v1);
        registry.attest(h, address(escrow), src, FULL, 0, "ipfs://x");

        IVerificationRegistry.MatchRecord memory m = registry.matchOf(h, v1);
        assertEq(uint8(m.verdict), uint8(FULL));
        assertEq(m.sourceHash, src);
        assertEq(m.timestamp, block.timestamp);
        assertEq(m.flags, 0);
    }

    // R1.2
    function test_R1_2_wrongCodeHashReverts() public {
        bytes32 wrong = address(fake).codehash;
        vm.expectRevert(
            abi.encodeWithSelector(IVerificationRegistry.CodeHashMismatch.selector, address(escrow), wrong, h)
        );
        vm.prank(v1);
        registry.attest(wrong, address(escrow), bytes32(0), FULL, 0, "");
    }

    // R1.3
    function test_R1_3_eoaOrEmptyAddressReverts() public {
        address eoa = makeAddr("eoa");
        vm.deal(eoa, 1 ether); // an existing account: codehash = keccak256("")
        vm.expectRevert(abi.encodeWithSelector(IVerificationRegistry.CodeHashMismatch.selector, eoa, h, keccak256("")));
        vm.prank(v1);
        registry.attest(h, eoa, bytes32(0), FULL, 0, "");

        address empty = makeAddr("never-used"); // a non-existent account: codehash = 0
        vm.expectRevert(abi.encodeWithSelector(IVerificationRegistry.CodeHashMismatch.selector, empty, h, bytes32(0)));
        vm.prank(v1);
        registry.attest(h, empty, bytes32(0), FULL, 0, "");
    }

    // R2.1
    function test_R2_1_mismatchDoesNotOverwriteOwnMatch() public {
        _attest(v1, address(escrow), FULL, 0);
        vm.expectEmit(true, true, true, false, address(registry));
        emit IVerificationRegistry.Attested(h, v1, address(escrow), MISMATCH, 0, bytes32(0), "");
        _attest(v1, address(escrow), MISMATCH, 0);
        assertEq(uint8(registry.matchOf(h, v1).verdict), uint8(FULL));
    }

    // R2.2 (T4 griefing)
    function test_R2_2_mismatchFromOthersChangesNothing() public {
        _verify(address(escrow), 2);
        (bool okBefore,) = wallet.isAllowed(address(escrow));
        assertTrue(okBefore);

        _attest(v3, address(escrow), MISMATCH, 0);
        _attest(stranger, address(escrow), MISMATCH, 0);

        assertEq(uint8(registry.matchOf(h, v1).verdict), uint8(FULL));
        assertEq(uint8(registry.matchOf(h, v2).verdict), uint8(FULL));
        assertEq(uint8(registry.matchOf(h, v3).verdict), uint8(IVerificationRegistry.Verdict.None));
        (bool okAfter,) = wallet.isAllowed(address(escrow));
        assertTrue(okAfter);
    }

    // R2.3
    function test_R2_3_latestMatchWins() public {
        _attest(v1, address(escrow), FULL, 0);
        _attest(v1, address(escrow), PARTIAL, 1);
        IVerificationRegistry.MatchRecord memory m = registry.matchOf(h, v1);
        assertEq(uint8(m.verdict), uint8(PARTIAL));
        assertEq(m.flags, 1);
    }

    // R2.4
    function test_R2_4_verdictNoneReverts() public {
        vm.expectRevert(IVerificationRegistry.InvalidVerdict.selector);
        vm.prank(v1);
        registry.attest(h, address(escrow), bytes32(0), IVerificationRegistry.Verdict.None, 0, "");
    }

    // R3.1
    function test_R3_1_flaggedSetsVetoAndKeepsMatch() public {
        _verify(address(escrow), 2);
        _attest(v1, address(escrow), FLAGGED, 0);
        assertTrue(registry.isFlagged(h, v1));
        assertEq(uint8(registry.matchOf(h, v1).verdict), uint8(FULL));
        (bool ok,) = wallet.isAllowed(address(escrow));
        assertFalse(ok);
    }

    // R3.2
    function test_R3_2_flagIsPerVerifier() public {
        _attest(v2, address(escrow), FULL, 0);
        _attest(v1, address(escrow), FLAGGED, 0);
        assertFalse(registry.isFlagged(h, v2));
        assertEq(uint8(registry.matchOf(h, v2).verdict), uint8(FULL));
    }

    // R4.1
    function test_R4_1_clearRemovesMatchAndFlag() public {
        _attest(v1, address(escrow), FULL, 0);
        _attest(v1, address(escrow), FLAGGED, 0);
        vm.expectEmit(true, true, false, false, address(registry));
        emit IVerificationRegistry.Cleared(h, v1);
        vm.prank(v1);
        registry.clear(h);
        assertFalse(registry.isFlagged(h, v1));
        assertEq(uint8(registry.matchOf(h, v1).verdict), uint8(IVerificationRegistry.Verdict.None));
    }

    // R4.2
    function test_R4_2_clearOnlyTouchesCallersRecord() public {
        _attest(v1, address(escrow), FULL, 0);
        vm.prank(stranger);
        registry.clear(h);
        assertEq(uint8(registry.matchOf(h, v1).verdict), uint8(FULL));
    }

    function testFuzz_R1_anyMismatchedHashReverts(bytes32 wrong) public {
        vm.assume(wrong != h);
        vm.expectRevert(
            abi.encodeWithSelector(IVerificationRegistry.CodeHashMismatch.selector, address(escrow), wrong, h)
        );
        vm.prank(v1);
        registry.attest(wrong, address(escrow), bytes32(0), FULL, 0, "");
    }
}
