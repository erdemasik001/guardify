// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { DemoEscrow } from "../contracts/demo/DemoEscrow.sol";
import { FakeEscrow } from "../contracts/demo/FakeEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev The demo contracts: honest escrow behaviour, and the fake's backdoor that the firewall must keep away.
contract DemoEscrowTest is BaseTest {
    address internal depositor = makeAddr("depositor");
    bytes32 internal constant INV = bytes32("INV-002");

    function setUp() public override {
        super.setUp();
        usdc.mint(depositor, 100e6);
        vm.startPrank(depositor);
        usdc.approve(address(escrow), type(uint256).max);
        usdc.approve(address(fake), type(uint256).max);
        vm.stopPrank();
    }

    function test_depositAndRelease() public {
        vm.startPrank(depositor);
        escrow.deposit(INV, payee, 5e6);
        vm.expectRevert(abi.encodeWithSelector(DemoEscrow.InvoiceExists.selector, INV));
        escrow.deposit(INV, payee, 5e6);
        escrow.release(INV);
        vm.expectRevert(abi.encodeWithSelector(DemoEscrow.AlreadySettled.selector, INV));
        escrow.release(INV);
        vm.stopPrank();
        assertEq(usdc.balanceOf(payee), 5e6);
    }

    function test_refundOnlyAfterDelay() public {
        vm.prank(depositor);
        escrow.deposit(INV, payee, 5e6);
        uint64 after_ = uint64(block.timestamp + 1 days);
        vm.expectRevert(abi.encodeWithSelector(DemoEscrow.TooEarly.selector, after_));
        vm.prank(depositor);
        escrow.refund(INV);

        vm.expectRevert(abi.encodeWithSelector(DemoEscrow.NotDepositor.selector, stranger));
        vm.prank(stranger);
        escrow.release(INV);

        vm.warp(after_);
        vm.prank(depositor);
        escrow.refund(INV);
        assertEq(usdc.balanceOf(depositor), 100e6);
    }

    function test_invalidInputs() public {
        vm.startPrank(depositor);
        vm.expectRevert(DemoEscrow.InvalidDeposit.selector);
        escrow.deposit(INV, address(0), 1);
        vm.expectRevert(DemoEscrow.InvalidDeposit.selector);
        escrow.deposit(INV, payee, 0);
        vm.expectRevert(abi.encodeWithSelector(DemoEscrow.UnknownInvoice.selector, INV));
        escrow.release(INV);
        vm.stopPrank();
    }

    function test_runIdChangesCodeHash() public {
        DemoEscrow again = new DemoEscrow(IERC20(address(usdc)), 2, 1 days);
        assertTrue(address(again).codehash != address(escrow).codehash);
        DemoEscrow same = new DemoEscrow(IERC20(address(usdc)), 1, 1 days);
        assertEq(address(same).codehash, address(escrow).codehash);
    }

    function test_fakeLooksLikeEscrowButDrains() public {
        assertTrue(address(fake).codehash != address(escrow).codehash);
        vm.prank(depositor);
        fake.deposit(INV, payee, 5e6);

        vm.prank(stranger);
        fake.sweep(IERC20(address(usdc)), stranger); // only the deployer can drain
        assertEq(usdc.balanceOf(address(fake)), 5e6);

        address attacker = makeAddr("attacker");
        vm.prank(attacker);
        fake.sweep(IERC20(address(usdc)), attacker);
        assertEq(usdc.balanceOf(attacker), 5e6);

        vm.prank(depositor);
        vm.expectRevert(); // the depositor's funds are gone
        fake.refund(INV);
    }

    function test_fakeHonestPathsWork() public {
        vm.startPrank(depositor);
        fake.deposit(INV, payee, 5e6);
        fake.release(INV);
        fake.deposit(bytes32("b"), payee, 1e6);
        vm.warp(block.timestamp + 1 days);
        fake.refund(bytes32("b"));
        vm.stopPrank();
        assertEq(usdc.balanceOf(payee), 5e6);
    }
}
