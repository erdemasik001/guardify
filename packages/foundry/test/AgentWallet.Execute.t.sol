// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { DemoEscrow } from "../contracts/demo/DemoEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { IERC20Errors } from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { ReentrantTarget } from "./mocks/Mocks.sol";

/// @dev docs/test-matrix.md §5 (execute / executeWithToken: W5, W6, W7, RE.1).
contract AgentWalletExecuteTest is BaseTest {
    bytes internal constant PING = abi.encodeWithSignature("ping()");

    function setUp() public override {
        super.setUp();
        _verify(address(echo), 2);
        _verify(address(escrow), 3);
        _verify(address(puller), 2);
    }

    function _exec(address target, uint256 value, bytes memory data) internal returns (bytes memory) {
        vm.prank(agent);
        return wallet.execute(target, value, data);
    }

    function _execToken(address target, uint256 amount, bytes memory data) internal returns (bytes memory) {
        vm.prank(agent);
        return wallet.executeWithToken(target, address(usdc), amount, data);
    }

    function test_executeVerifiedTarget() public {
        _exec(address(echo), 0, PING);
        assertEq(echo.calls(), 1);
    }

    // W5.1
    function test_W5_1_eoaTargetReverts() public {
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.TargetNotAllowed.selector, payee, AgentWallet.Reason.NoCode));
        _exec(payee, 0, PING);
    }

    // W5.2
    function test_W5_2_selfTargetReverts() public {
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.ForbiddenTarget.selector, address(wallet)));
        _exec(address(wallet), 0, abi.encodeCall(AgentWallet.revokeAgent, ()));
    }

    // W5.3 (T2): a policy token is never a call target, even if verified or manually allowed
    function test_W5_3_policyTokenTargetReverts() public {
        _verify(address(usdc), 3);
        vm.prank(owner);
        wallet.setManualAllow(address(usdc), true);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.ForbiddenTarget.selector, address(usdc)));
        _exec(address(usdc), 0, abi.encodeWithSignature("totalSupply()"));
    }

    // W5.4: every banned selector, checked against its signature
    function test_W5_4_bannedSelectors() public {
        string[10] memory sigs = [
            "transfer(address,uint256)",
            "transferFrom(address,address,uint256)",
            "approve(address,uint256)",
            "increaseAllowance(address,uint256)",
            "setApprovalForAll(address,bool)",
            "safeTransferFrom(address,address,uint256)",
            "safeTransferFrom(address,address,uint256,bytes)",
            "safeTransferFrom(address,address,uint256,uint256,bytes)",
            "safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)",
            "permit(address,address,uint256,uint256,uint8,bytes32,bytes32)"
        ];
        for (uint256 i; i < sigs.length; ++i) {
            bytes4 sel = bytes4(keccak256(bytes(sigs[i])));
            bytes memory data = abi.encodePacked(sel, uint256(1), uint256(2));
            vm.expectRevert(abi.encodeWithSelector(AgentWallet.ForbiddenSelector.selector, sel));
            _exec(address(echo), 0, data);
            vm.expectRevert(abi.encodeWithSelector(AgentWallet.ForbiddenSelector.selector, sel));
            _execToken(address(echo), 1, data);
        }
    }

    // W5.5: calldata shorter than 4 bytes is a plain call (selector 0)
    function test_W5_5_shortCalldataIsPlainCall() public {
        vm.expectEmit(true, false, false, true, address(wallet));
        emit AgentWallet.CallExecuted(address(echo), address(echo).codehash, bytes4(0), 0, address(0), 0);
        _exec(address(echo), 0, hex"0102");
        assertEq(echo.calls(), 1);
    }

    function test_unverifiedTargetReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.TargetNotAllowed.selector, address(fake), AgentWallet.Reason.BelowQuorum)
        );
        _execToken(address(fake), 5 * USDC_UNIT, abi.encodeCall(DemoEscrow.deposit, (bytes32("INV-003"), payee, 5e6)));
    }

    // W6.1 + W6.5 (scene 2)
    function test_W6_1_escrowDepositBoundedApproval() public {
        uint256 amount = 5 * USDC_UNIT;
        bytes memory data = _depositCall(bytes32("INV-002"), amount);

        vm.expectEmit(true, true, true, true, address(wallet));
        emit AgentWallet.PaymentExecuted(
            0, address(usdc), address(escrow), amount, bytes32(0), AgentWallet.PayKind.Call
        );
        vm.expectEmit(true, false, false, true, address(wallet));
        emit AgentWallet.CallExecuted(
            address(escrow), address(escrow).codehash, DemoEscrow.deposit.selector, 0, address(usdc), amount
        );
        _execToken(address(escrow), amount, data);
        vm.snapshotGasLastCall("executeWithToken_escrow_deposit");

        assertEq(usdc.balanceOf(address(escrow)), amount);
        assertEq(usdc.allowance(address(wallet), address(escrow)), 0);
        assertEq(wallet.spentInWindow(address(usdc)), amount);
        (address depositor,, uint256 deposited,,) = escrow.deposits(bytes32("INV-002"));
        assertEq(depositor, address(wallet));
        assertEq(deposited, amount);
    }

    // W6.2: a target that pulls more than approved reverts the whole call
    function test_W6_2_greedyTargetReverts() public {
        uint256 amount = USDC_UNIT;
        bytes memory data = abi.encodeCall(puller.pull, (IERC20(address(usdc)), amount + 1));
        vm.expectRevert(
            abi.encodeWithSelector(
                IERC20Errors.ERC20InsufficientAllowance.selector, address(puller), amount, amount + 1
            )
        );
        _execToken(address(puller), amount, data);
        assertEq(usdc.allowance(address(wallet), address(puller)), 0);
        assertEq(wallet.spentInWindow(address(usdc)), 0);
    }

    // W6.3: a target that pulls less: allowance reset, full amount counted
    function test_W6_3_partialPullCountsFullAmount() public {
        uint256 amount = 4 * USDC_UNIT;
        _execToken(address(puller), amount, abi.encodeCall(puller.pull, (IERC20(address(usdc)), USDC_UNIT)));
        assertEq(usdc.balanceOf(address(puller)), USDC_UNIT);
        assertEq(usdc.allowance(address(wallet), address(puller)), 0);
        assertEq(wallet.spentInWindow(address(usdc)), amount);
    }

    // W6.4 (D5)
    function test_W6_4_aboveThresholdReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(AgentWallet.AboveThreshold.selector, address(usdc), THRESHOLD + 1, THRESHOLD)
        );
        _execToken(address(escrow), THRESHOLD + 1, _depositCall(bytes32("x"), THRESHOLD + 1));
    }

    function test_executeWithTokenValidation() public {
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.TokenNotConfigured.selector, address(0)));
        vm.prank(agent);
        wallet.executeWithToken(address(echo), address(0), 1, PING);
        vm.expectRevert(AgentWallet.ZeroAmount.selector);
        _execToken(address(echo), 0, PING);
    }

    function test_executeWithTokenRespectsCap() public {
        _execToken(address(puller), THRESHOLD, abi.encodeCall(puller.pull, (IERC20(address(usdc)), THRESHOLD)));
        _execToken(address(puller), THRESHOLD, abi.encodeCall(puller.pull, (IERC20(address(usdc)), THRESHOLD)));
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.CapExceeded.selector, address(usdc), CAP, 1, CAP));
        _execToken(address(puller), 1, abi.encodeCall(puller.pull, (IERC20(address(usdc)), 1)));
    }

    // W7.1
    function test_W7_1_valueWithoutNativePolicyReverts() public {
        vm.deal(address(wallet), 1 ether);
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.TokenNotConfigured.selector, address(0)));
        _exec(address(echo), 1, PING);
    }

    // W7.2
    function test_W7_2_valueCountsOnNativePolicy() public {
        vm.deal(address(wallet), 1 ether);
        vm.prank(owner);
        wallet.setTokenPolicy(address(0), 0.1 ether, 0.05 ether);
        _exec(address(echo), 0.05 ether, PING);
        assertEq(echo.lastValue(), 0.05 ether);
        assertEq(wallet.spentInWindow(address(0)), 0.05 ether);

        vm.expectRevert(abi.encodeWithSelector(AgentWallet.AboveThreshold.selector, address(0), 0.06 ether, 0.05 ether));
        _exec(address(echo), 0.06 ether, PING);
    }

    // RE.1 (T8): a target that is also the agent cannot re-enter during executeWithToken
    function test_RE_1_reentrancyBlocked() public {
        for (uint256 i; i < 2; ++i) {
            ReentrantTarget r = new ReentrantTarget();
            r.configure(wallet, address(usdc), i == 1);
            _verify(address(r), 2);
            vm.prank(owner);
            wallet.setAgent(address(r), uint64(block.timestamp + 1 days));
            vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
            r.attack(1);
        }
    }

    /// @dev Fuzz: after any executeWithToken (success or revert), no allowance remains.
    function testFuzz_allowanceAlwaysZero(uint256 amount, uint256 pulled) public {
        amount = bound(amount, 1, THRESHOLD);
        pulled = bound(pulled, 0, amount + 1);
        vm.prank(agent);
        try wallet.executeWithToken(
            address(puller), address(usdc), amount, abi.encodeCall(puller.pull, (IERC20(address(usdc)), pulled))
        ) {
            assertLe(pulled, amount);
            assertEq(wallet.spentInWindow(address(usdc)), amount);
        } catch {
            assertGt(pulled, amount);
        }
        assertEq(usdc.allowance(address(wallet), address(puller)), 0);
    }
}
