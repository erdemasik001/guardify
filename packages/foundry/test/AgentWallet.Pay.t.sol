// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { MockUSDC } from "./mocks/Mocks.sol";
import { IVerificationRegistry } from "../contracts/interfaces/IVerificationRegistry.sol";

/// @dev docs/test-matrix.md §4 (pay: W2, W3, W4).
contract AgentWalletPayTest is BaseTest {
    // W2.1 (scene 1)
    function test_W2_1_payEoaUnderThreshold() public {
        uint256 amount = USDC_UNIT / 100; // 0.01 USDC data-API fee
        vm.expectEmit(true, true, true, true, address(wallet));
        emit AgentWallet.PaymentExecuted(0, address(usdc), payee, amount, bytes32("memo"), AgentWallet.PayKind.Auto);
        assertEq(_pay(payee, amount), 0);
        assertEq(usdc.balanceOf(payee), amount);
        assertEq(wallet.spentInWindow(address(usdc)), amount);
        vm.snapshotGasLastCall("pay_auto");
    }

    // W2.2 (T1, scene 3 part B)
    function test_W2_2_payUnverifiedContractReverts() public {
        _attestBy(address(fake), 3, _mismatch(), 0); // mismatches are events only
        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.TargetNotAllowed.selector, address(fake), AgentWallet.Reason.BelowQuorum)
        );
        _pay(address(fake), 5 * USDC_UNIT);
        assertEq(usdc.balanceOf(address(fake)), 0);
    }

    // W2.3
    function test_W2_3_payVerifiedContract() public {
        _verify(address(escrow), 2);
        _pay(address(escrow), USDC_UNIT);
        assertEq(usdc.balanceOf(address(escrow)), USDC_UNIT);
    }

    // W2.4
    function test_W2_4_payTokenContractReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.TargetNotAllowed.selector, address(usdc), AgentWallet.Reason.BelowQuorum)
        );
        _pay(address(usdc), 1);
    }

    function test_payToSelfOrZeroReverts() public {
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.ForbiddenTarget.selector, address(wallet)));
        _pay(address(wallet), 1);
        vm.expectRevert(AgentWallet.ZeroAddress.selector);
        _pay(address(0), 1);
        vm.expectRevert(AgentWallet.ZeroAmount.selector);
        _pay(payee, 0);
    }

    // W2.5
    function test_W2_5_payeeAllowlist() public {
        vm.prank(owner);
        wallet.setPayeeAllowlist(true);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.PayeeNotAllowed.selector, payee));
        _pay(payee, 1);

        vm.prank(owner);
        wallet.setPayee(payee, true);
        _pay(payee, 1);
        assertEq(usdc.balanceOf(payee), 1);
    }

    // W3.1: an unconfigured token cannot be spent (default deny)
    function test_W3_1_unconfiguredTokenReverts() public {
        MockUSDC other = new MockUSDC();
        other.mint(address(wallet), 1e6);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.TokenNotConfigured.selector, address(other)));
        vm.prank(agent);
        wallet.pay(address(other), payee, 1, bytes32(0));

        // native ETH has no policy either
        vm.deal(address(wallet), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.TokenNotConfigured.selector, address(0)));
        vm.prank(agent);
        wallet.pay(address(0), payee, 1, bytes32(0));
    }

    // W3.2
    function test_W3_2_capIsExact() public {
        _pay(payee, THRESHOLD);
        _pay(payee, THRESHOLD);
        assertEq(wallet.spentInWindow(address(usdc)), CAP);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.CapExceeded.selector, address(usdc), CAP, 1, CAP));
        _pay(payee, 1);
    }

    // W4.1
    function test_W4_1_amountEqualToThresholdExecutes() public {
        assertEq(_pay(payee, THRESHOLD), 0);
        assertEq(usdc.balanceOf(payee), THRESHOLD);
    }

    // W4.2
    function test_W4_2_aboveThresholdQueues() public {
        uint256 amount = THRESHOLD + 1;
        vm.expectEmit(true, true, true, true, address(wallet));
        emit AgentWallet.PaymentQueued(1, address(usdc), payee, amount, bytes32("memo"));
        uint256 id = _pay(payee, amount);
        vm.snapshotGasLastCall("pay_queued");
        assertEq(id, 1);
        assertEq(usdc.balanceOf(payee), 0);
        assertEq(wallet.spentInWindow(address(usdc)), 0);
        assertEq(wallet.openPendingCount(), 1);
        AgentWallet.PendingPayment memory p = wallet.pending(id);
        assertEq(p.to, payee);
        assertEq(p.amount, amount);
        assertEq(uint8(p.status), uint8(AgentWallet.PendingStatus.Open));
    }

    function test_queueToUnverifiedContractReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.TargetNotAllowed.selector, address(fake), AgentWallet.Reason.BelowQuorum)
        );
        _pay(address(fake), 50 * USDC_UNIT);
    }

    // W4.3
    function test_W4_3_thresholdAboveCapReverts() public {
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.InvalidPolicy.selector, 10, 11));
        vm.prank(owner);
        wallet.setTokenPolicy(address(usdc), 10, 11);

        uint256 tooBig = uint256(type(uint192).max) + 1;
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.InvalidPolicy.selector, tooBig, 0));
        vm.prank(owner);
        wallet.setTokenPolicy(address(usdc), tooBig, 0);
    }

    function test_payNativeEth() public {
        vm.deal(address(wallet), 1 ether);
        vm.prank(owner);
        wallet.setTokenPolicy(address(0), 0.1 ether, 0.05 ether);
        assertFalse(wallet.isPolicyToken(address(0)));
        vm.prank(agent);
        wallet.pay(address(0), payee, 0.05 ether, bytes32(0));
        assertEq(payee.balance, 0.05 ether);
        assertEq(wallet.spentInWindow(address(0)), 0.05 ether);
    }

    /// @dev Fuzz amounts: below or at threshold executes and counts; above queues and does not count.
    function testFuzz_payAmounts(uint256 amount) public {
        amount = bound(amount, 1, 100 * USDC_UNIT);
        uint256 id = _pay(payee, amount);
        if (amount <= THRESHOLD) {
            assertEq(id, 0);
            assertEq(usdc.balanceOf(payee), amount);
            assertEq(wallet.spentInWindow(address(usdc)), amount);
        } else {
            assertEq(id, 1);
            assertEq(usdc.balanceOf(payee), 0);
            assertEq(wallet.spentInWindow(address(usdc)), 0);
        }
    }

    function _mismatch() internal pure returns (IVerificationRegistry.Verdict) {
        return IVerificationRegistry.Verdict.Mismatch;
    }
}
