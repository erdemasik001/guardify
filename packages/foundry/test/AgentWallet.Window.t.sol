// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";

/// @dev docs/test-matrix.md §6 (D2: 24 × 1 h ring buffer).
///      Guarantee: auto-executed spend inside any 23-hour interval is at most the cap. A spend leaves the window
///      at the start of the 24th clock hour after the hour it was made in.
contract AgentWalletWindowTest is BaseTest {
    function _capError(uint256 spent, uint256 amount) internal view returns (bytes memory) {
        return abi.encodeWithSelector(AgentWallet.CapExceeded.selector, address(usdc), spent, amount, CAP);
    }

    // D2.1 + D2.3
    function test_D2_1_fullCapBlockedUntilBucketRollsOut() public {
        _pay(payee, THRESHOLD);
        _pay(payee, THRESHOLD);
        vm.warp(T0 + 23 hours + 59 minutes);
        vm.expectRevert(_capError(CAP, 1));
        _pay(payee, 1);

        vm.warp(T0 + 24 hours);
        assertEq(wallet.spentInWindow(address(usdc)), 0);
        _pay(payee, THRESHOLD);
        _pay(payee, THRESHOLD);
        assertEq(wallet.spentInWindow(address(usdc)), CAP);
    }

    // D2.2
    function test_D2_2_spendAt0059CountsUntil2359() public {
        vm.warp(T0 + 59 minutes);
        _pay(payee, THRESHOLD);
        vm.warp(T0 + 12 hours);
        _pay(payee, THRESHOLD);
        vm.warp(T0 + 23 hours + 59 minutes);
        vm.expectRevert(_capError(CAP, 1));
        _pay(payee, 1);
        vm.warp(T0 + 24 hours);
        assertEq(wallet.spentInWindow(address(usdc)), THRESHOLD);
    }

    // D2.4: a bucket reused after > 24 h does not carry its old amount
    function test_D2_4_staleBucketNotCounted() public {
        _pay(payee, 7 * USDC_UNIT);
        vm.warp(T0 + 48 hours + 10 minutes); // same ring slot (hour % 24), two days later
        assertEq(wallet.spentInWindow(address(usdc)), 0);
        _pay(payee, 3 * USDC_UNIT);
        assertEq(wallet.spentInWindow(address(usdc)), 3 * USDC_UNIT);
        vm.warp(T0 + 49 hours);
        assertEq(wallet.spentInWindow(address(usdc)), 3 * USDC_UNIT);
    }

    // D2.6: lowering the cap below today's spend blocks further spend and keeps the record
    function test_D2_6_lowerCapBelowSpend() public {
        _pay(payee, 8 * USDC_UNIT);
        vm.prank(owner);
        wallet.setTokenPolicy(address(usdc), 5 * USDC_UNIT, 5 * USDC_UNIT);
        assertEq(wallet.spentInWindow(address(usdc)), 8 * USDC_UNIT);
        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.CapExceeded.selector, address(usdc), 8 * USDC_UNIT, 1, 5 * USDC_UNIT)
        );
        _pay(payee, 1);
    }

    /// @dev D2.5 fuzz: random spends at random times. Checks the wallet's total against an independent model,
    ///      and that every 23-hour interval holds at most the cap.
    function testFuzz_D2_5_anyWindowWithinCap(uint256 seed) public {
        uint256 steps = 30;
        uint256[] memory times = new uint256[](steps);
        uint256[] memory amounts = new uint256[](steps);
        uint256 n;
        uint256 t = T0;

        for (uint256 i; i < steps; ++i) {
            seed = uint256(keccak256(abi.encode(seed, i)));
            t += seed % 6 hours;
            vm.warp(t);
            uint256 amount = 1 + (seed >> 64) % THRESHOLD;

            // model: sum of successful spends whose clock hour is within the last 24 hours
            uint256 modelSpent;
            for (uint256 j; j < n; ++j) {
                if (t / 1 hours - times[j] / 1 hours < 24) modelSpent += amounts[j];
            }
            assertEq(wallet.spentInWindow(address(usdc)), modelSpent, "model");

            vm.prank(agent);
            try wallet.pay(address(usdc), payee, amount, bytes32(0)) {
                assertLe(modelSpent + amount, CAP);
                times[n] = t;
                amounts[n] = amount;
                n++;
            } catch {
                assertGt(modelSpent + amount, CAP);
            }
        }

        for (uint256 i; i < n; ++i) {
            uint256 sum;
            for (uint256 j; j < n; ++j) {
                if (times[j] >= times[i] && times[j] <= times[i] + 23 hours) sum += amounts[j];
            }
            assertLe(sum, CAP, "23h window");
        }
    }
}
