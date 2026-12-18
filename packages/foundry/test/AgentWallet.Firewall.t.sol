// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { IVerificationRegistry } from "../contracts/interfaces/IVerificationRegistry.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { SimpleImpl } from "./mocks/Mocks.sol";

/// @dev docs/test-matrix.md §3 (isAllowed, one test per branch), D4, T5, T11, T12.
contract AgentWalletFirewallTest is BaseTest {
    IVerificationRegistry.Verdict internal constant FULL = IVerificationRegistry.Verdict.FullMatch;
    uint8 internal constant DELEGATE = 1;

    function _assertReason(address target, bool expectedOk, AgentWallet.Reason expected) internal view {
        (bool ok, AgentWallet.Reason reason) = wallet.isAllowed(target);
        assertEq(ok, expectedOk, "ok");
        assertEq(uint8(reason), uint8(expected), "reason");
    }

    // F.1
    function test_F1_manualAllowWinsWithZeroMatches() public {
        vm.prank(owner);
        wallet.setManualAllow(address(fake), true);
        _assertReason(address(fake), true, AgentWallet.Reason.ManualAllow);
    }

    // F.2
    function test_F2_noCode() public {
        _assertReason(payee, false, AgentWallet.Reason.NoCode);
        vm.deal(payee, 1); // existing EOA: codehash = keccak256("")
        _assertReason(payee, false, AgentWallet.Reason.NoCode);
    }

    // F.3
    function test_F3_quorumReached() public {
        _verify(address(escrow), 2);
        _assertReason(address(escrow), true, AgentWallet.Reason.Verified);
    }

    // F.4
    function test_F4_belowQuorum() public {
        _verify(address(escrow), 1);
        _assertReason(address(escrow), false, AgentWallet.Reason.BelowQuorum);
    }

    // F.5
    function test_F5_trustedFlagVetoes() public {
        _verify(address(escrow), 2);
        _attest(v3, address(escrow), IVerificationRegistry.Verdict.Flagged, 0);
        _assertReason(address(escrow), false, AgentWallet.Reason.Flagged);
    }

    // F.6
    function test_F6_untrustedFlagIgnored() public {
        _verify(address(escrow), 2);
        _attest(stranger, address(escrow), IVerificationRegistry.Verdict.Flagged, 0);
        _assertReason(address(escrow), true, AgentWallet.Reason.Verified);
    }

    // F.7
    function test_F7_untrustedMatchesIgnored() public {
        _attest(stranger, address(escrow), FULL, 0);
        _attest(makeAddr("sybil"), address(escrow), FULL, 0);
        _assertReason(address(escrow), false, AgentWallet.Reason.BelowQuorum);
    }

    // F.8
    function test_F8_partialMatchCounts() public {
        _attestBy(address(escrow), 2, IVerificationRegistry.Verdict.PartialMatch, 0);
        _assertReason(address(escrow), true, AgentWallet.Reason.Verified);
    }

    // F.9 (D4)
    function test_F9_delegatingCodeDeniedByDefault() public {
        _attest(v1, address(escrow), FULL, DELEGATE);
        _attest(v2, address(escrow), FULL, 0);
        _assertReason(address(escrow), false, AgentWallet.Reason.DelegatingCode);
    }

    // F.10 + F.13
    function test_F10_F13_delegatingCodeAllowedByOwner() public {
        _attest(v1, address(escrow), FULL, DELEGATE);
        _attest(v2, address(escrow), FULL, 0);

        vm.expectRevert();
        vm.prank(stranger);
        wallet.setAllowDelegatecallCode(true);

        vm.expectEmit(false, false, false, true, address(wallet));
        emit AgentWallet.DelegatecallCodeAllowed(true);
        vm.prank(owner);
        wallet.setAllowDelegatecallCode(true);
        assertTrue(wallet.allowDelegatecallCode());
        _assertReason(address(escrow), true, AgentWallet.Reason.Verified);
    }

    // F.11
    function test_F11_replacedVerifiersNoLongerCount() public {
        _verify(address(escrow), 3);
        address[] memory fresh = new address[](2);
        fresh[0] = makeAddr("new1");
        fresh[1] = makeAddr("new2");
        vm.prank(owner);
        wallet.setVerifiers(fresh, 1);
        _assertReason(address(escrow), false, AgentWallet.Reason.BelowQuorum);
        assertEq(wallet.verifiers().length, 2);
        assertEq(wallet.quorum(), 1);
    }

    // F.12
    function test_F12_clearDropsBelowQuorum() public {
        _verify(address(escrow), 2);
        bytes32 h = address(escrow).codehash;
        vm.prank(v2);
        registry.clear(h);
        _assertReason(address(escrow), false, AgentWallet.Reason.BelowQuorum);
    }

    // setVerifiers validation
    function test_setVerifiersValidation() public {
        address[] memory none = new address[](0);
        address[] memory eleven = new address[](11);
        for (uint256 i; i < 11; ++i) {
            eleven[i] = address(uint160(i + 1));
        }
        address[] memory dup = new address[](3);
        dup[0] = v1;
        dup[1] = v2;
        dup[2] = v1;
        address[] memory zero = new address[](2);
        zero[0] = v1;

        vm.startPrank(owner);
        vm.expectRevert(AgentWallet.InvalidVerifiers.selector);
        wallet.setVerifiers(none, 1);
        vm.expectRevert(AgentWallet.InvalidVerifiers.selector);
        wallet.setVerifiers(eleven, 1);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.InvalidQuorum.selector, uint8(0), uint256(3)));
        wallet.setVerifiers(verifierSet, 0);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.InvalidQuorum.selector, uint8(4), uint256(3)));
        wallet.setVerifiers(verifierSet, 4);
        vm.expectRevert(AgentWallet.InvalidVerifiers.selector);
        wallet.setVerifiers(dup, 2);
        vm.expectRevert(AgentWallet.InvalidVerifiers.selector);
        wallet.setVerifiers(zero, 1);
        vm.stopPrank();
    }

    /// @dev Fuzz over 1–10 verifiers and every k: allowed iff matches ≥ k.
    function testFuzz_quorum(uint8 nRaw, uint8 kRaw, uint8 mRaw) public {
        uint256 n = bound(nRaw, 1, 10);
        uint8 k = uint8(bound(kRaw, 1, n));
        uint256 m = bound(mRaw, 0, n);
        address[] memory vs = new address[](n);
        for (uint256 i; i < n; ++i) {
            vs[i] = address(uint160(0x1000 + i));
        }
        vm.prank(owner);
        wallet.setVerifiers(vs, k);
        for (uint256 i; i < m; ++i) {
            _attest(vs[i], address(escrow), FULL, 0);
        }
        (bool ok, AgentWallet.Reason reason) = wallet.isAllowed(address(escrow));
        assertEq(ok, m >= k);
        assertEq(uint8(reason), uint8(m >= k ? AgentWallet.Reason.Verified : AgentWallet.Reason.BelowQuorum));
    }

    // T5: two proxies share one code hash; verifying one "verifies" the other unless the verifier reports
    // FLAG_DELEGATECALL, which the wallet denies by default (D4).
    function test_T5_identicalProxiesShareCodeHash() public {
        SimpleImpl honest = new SimpleImpl();
        SimpleImpl evil = new SimpleImpl();
        ERC1967Proxy p1 = new ERC1967Proxy(address(honest), abi.encodeCall(SimpleImpl.setValue, (1)));
        ERC1967Proxy p2 = new ERC1967Proxy(address(evil), abi.encodeCall(SimpleImpl.setValue, (2)));
        assertEq(address(p1).codehash, address(p2).codehash);

        _attestBy(address(p1), 2, FULL, DELEGATE);
        _assertReason(address(p2), false, AgentWallet.Reason.DelegatingCode);
        _assertReason(address(p1), false, AgentWallet.Reason.DelegatingCode);
    }

    // T11: the firewall is keyed by code hash, so different code at a verified address is not verified.
    function test_T11_codeSwapAtVerifiedAddressIsDenied() public {
        _verify(address(escrow), 3);
        vm.etch(address(escrow), address(fake).code);
        _assertReason(address(escrow), false, AgentWallet.Reason.BelowQuorum);
    }

    // T12: an EIP-7702 delegated EOA has code (0xef0100 || impl), so it is treated as an unverified contract.
    function test_T12_delegatedEoaIsUnverifiedContract() public {
        (address eoa, uint256 pk) = makeAddrAndKey("7702-eoa");
        SimpleImpl impl = new SimpleImpl();
        vm.signAndAttachDelegation(address(impl), pk);
        assertEq(eoa.code.length, 23);
        _assertReason(eoa, false, AgentWallet.Reason.BelowQuorum);

        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.TargetNotAllowed.selector, eoa, AgentWallet.Reason.BelowQuorum)
        );
        _pay(eoa, 1);
    }

    // Gas snapshots: isAllowed with 1, 3 and 10 verifiers, all matching.
    function _gasSetup(uint256 n) internal {
        address[] memory vs = new address[](n);
        for (uint256 i; i < n; ++i) {
            vs[i] = address(uint160(0x2000 + i));
            _attest(vs[i], address(escrow), FULL, 0);
        }
        vm.prank(owner);
        wallet.setVerifiers(vs, uint8(n));
    }

    function test_gas_isAllowed_1() public {
        _gasSetup(1);
        wallet.isAllowed(address(escrow));
        vm.snapshotGasLastCall("isAllowed_1_verifier");
    }

    function test_gas_isAllowed_3() public {
        _gasSetup(3);
        wallet.isAllowed(address(escrow));
        vm.snapshotGasLastCall("isAllowed_3_verifiers");
    }

    function test_gas_isAllowed_10() public {
        _gasSetup(10);
        wallet.isAllowed(address(escrow));
        vm.snapshotGasLastCall("isAllowed_10_verifiers");
    }
}
