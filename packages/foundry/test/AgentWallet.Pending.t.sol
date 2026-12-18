// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { IERC20Errors } from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";

/// @dev docs/test-matrix.md §7 (pending queue: W4, W8, D3).
contract AgentWalletPendingTest is BaseTest {
    uint256 internal constant BIG = 50 * USDC_UNIT; // scene 4 invoice

    // W8.1 (scene 4)
    function test_W8_1_approvePays() public {
        uint256 id = _pay(payee, BIG);
        vm.expectEmit(true, false, false, false, address(wallet));
        emit AgentWallet.PaymentApproved(id);
        vm.expectEmit(true, true, true, true, address(wallet));
        emit AgentWallet.PaymentExecuted(id, address(usdc), payee, BIG, bytes32("memo"), AgentWallet.PayKind.Approved);
        vm.prank(owner);
        wallet.approve(id);
        vm.snapshotGasLastCall("approve");
        assertEq(usdc.balanceOf(payee), BIG);
        assertEq(uint8(wallet.pending(id).status), uint8(AgentWallet.PendingStatus.Approved));
        assertEq(wallet.openPendingCount(), 0);
    }

    // W8.2 (D3)
    function test_W8_2_approvedDoesNotCountAgainstCap() public {
        uint256 id = _pay(payee, BIG);
        vm.prank(owner);
        wallet.approve(id);
        assertEq(wallet.spentInWindow(address(usdc)), 0);
        _pay(payee, THRESHOLD);
        _pay(payee, THRESHOLD); // the full cap is still available
    }

    // W8.3
    function test_W8_3_rejectAndNoDoubleSettle() public {
        uint256 id = _pay(payee, BIG);
        vm.expectEmit(true, false, false, false, address(wallet));
        emit AgentWallet.PaymentRejected(id);
        vm.prank(owner);
        wallet.reject(id);
        assertEq(usdc.balanceOf(payee), 0);

        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.PendingNotOpen.selector, id));
        wallet.approve(id);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.PendingNotOpen.selector, id));
        wallet.reject(id);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.PendingNotOpen.selector, 99));
        wallet.approve(99);
        vm.stopPrank();
    }

    // W8.4
    function test_W8_4_expiredCannotBeApproved() public {
        uint256 id = _pay(payee, BIG);
        vm.warp(block.timestamp + 7 days);
        vm.prank(owner);
        wallet.approve(id); // exactly at 7 days: still valid

        uint256 id2 = _pay(payee, BIG);
        vm.warp(block.timestamp + 7 days + 1);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.PendingExpired.selector, id2));
        vm.prank(owner);
        wallet.approve(id2);
    }

    // W8.5 (T9)
    function test_W8_5_twentyFirstOpenItemReverts() public {
        for (uint256 i; i < 20; ++i) {
            _pay(payee, BIG);
        }
        vm.expectRevert(AgentWallet.PendingLimitReached.selector);
        _pay(payee, BIG);
    }

    // W8.6: recipient lost its quorum between queue and approve
    function test_W8_6_approveRechecksFirewall() public {
        _verify(address(escrow), 2);
        uint256 id = _pay(address(escrow), BIG);
        vm.prank(v1);
        registry.clear(address(escrow).codehash);
        vm.expectRevert(
            abi.encodeWithSelector(
                AgentWallet.TargetNotAllowed.selector, address(escrow), AgentWallet.Reason.BelowQuorum
            )
        );
        vm.prank(owner);
        wallet.approve(id);
    }

    function test_approveRechecksPayeeAllowlist() public {
        uint256 id = _pay(payee, BIG);
        vm.prank(owner);
        wallet.setPayeeAllowlist(true);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.PayeeNotAllowed.selector, payee));
        vm.prank(owner);
        wallet.approve(id);
    }

    // W8.7
    function test_W8_7_approveWhilePaused() public {
        uint256 id = _pay(payee, BIG);
        vm.startPrank(owner);
        wallet.pause();
        wallet.approve(id);
        vm.stopPrank();
        assertEq(usdc.balanceOf(payee), BIG);
    }

    // W8.8
    function test_W8_8_insufficientBalanceKeepsItemOpen() public {
        uint256 id = _pay(payee, 150 * USDC_UNIT);
        vm.expectRevert(
            abi.encodeWithSelector(
                IERC20Errors.ERC20InsufficientBalance.selector, address(wallet), 100 * USDC_UNIT, 150 * USDC_UNIT
            )
        );
        vm.prank(owner);
        wallet.approve(id);
        assertEq(uint8(wallet.pending(id).status), uint8(AgentWallet.PendingStatus.Open));
        assertEq(wallet.openPendingCount(), 1);
    }

    // W8.9
    function test_W8_9_expiredItemCountsUntilRejected() public {
        uint256 first = _pay(payee, BIG);
        vm.warp(block.timestamp + 8 days); // the first item is now expired
        for (uint256 i; i < 19; ++i) {
            _pay(payee, BIG);
        }
        vm.expectRevert(AgentWallet.PendingLimitReached.selector);
        _pay(payee, BIG);

        vm.prank(owner);
        wallet.reject(first);
        assertEq(wallet.openPendingCount(), 19);
        _pay(payee, BIG);
        assertEq(wallet.openPendingCount(), 20);
    }
}
