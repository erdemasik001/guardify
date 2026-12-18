// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { BaseTest } from "./Base.t.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { IVerificationRegistry } from "../contracts/interfaces/IVerificationRegistry.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";

/// @dev docs/test-matrix.md §2 (W1 and the access-control matrix).
contract AgentWalletAccessTest is BaseTest {
    function setUp() public override {
        super.setUp();
        _verify(address(echo), 2);
    }

    function _agentCalls() internal view returns (bytes[] memory c) {
        c = new bytes[](3);
        c[0] = abi.encodeCall(AgentWallet.pay, (address(usdc), payee, 1, bytes32(0)));
        c[1] = abi.encodeCall(AgentWallet.execute, (address(echo), 0, abi.encodeWithSignature("ping()")));
        c[2] = abi.encodeCall(
            AgentWallet.executeWithToken, (address(echo), address(usdc), 1, abi.encodeWithSignature("ping()"))
        );
    }

    function _ownerCalls() internal view returns (bytes[] memory c) {
        c = new bytes[](14);
        c[0] = abi.encodeCall(AgentWallet.setTokenPolicy, (address(usdc), 1, 1));
        c[1] = abi.encodeCall(AgentWallet.setVerifiers, (verifierSet, 1));
        c[2] = abi.encodeCall(AgentWallet.setManualAllow, (address(echo), true));
        c[3] = abi.encodeCall(AgentWallet.setAllowDelegatecallCode, (true));
        c[4] = abi.encodeCall(AgentWallet.setPayeeAllowlist, (true));
        c[5] = abi.encodeCall(AgentWallet.setPayee, (payee, true));
        c[6] = abi.encodeCall(AgentWallet.setAgent, (stranger, uint64(block.timestamp + 1 days)));
        c[7] = abi.encodeCall(AgentWallet.revokeAgent, ());
        c[8] = abi.encodeCall(AgentWallet.pause, ());
        c[9] = abi.encodeCall(AgentWallet.unpause, ());
        c[10] = abi.encodeCall(AgentWallet.approve, (1));
        c[11] = abi.encodeCall(AgentWallet.reject, (1));
        c[12] = abi.encodeCall(AgentWallet.withdraw, (address(usdc), stranger, 1));
        c[13] = abi.encodeCall(Ownable.transferOwnership, (stranger));
    }

    // W1.1
    function test_W1_1_agentFunctionsRejectOthers() public {
        bytes[] memory c = _agentCalls();
        address[2] memory callers = [stranger, owner];
        for (uint256 i; i < callers.length; ++i) {
            for (uint256 j; j < c.length; ++j) {
                vm.prank(callers[i]);
                (bool ok, bytes memory ret) = address(wallet).call(c[j]);
                assertFalse(ok);
                assertEq(ret, abi.encodeWithSelector(AgentWallet.NotAgent.selector, callers[i]));
            }
        }
    }

    // W1.2
    function test_W1_2_agentAllowedJustBeforeExpiry() public {
        vm.warp(wallet.agentExpiry() - 1);
        assertEq(_pay(payee, 1), 0);
    }

    // W1.3
    function test_W1_3_agentRejectedAtExpiry() public {
        uint64 expiry = wallet.agentExpiry();
        vm.warp(expiry);
        bytes[] memory c = _agentCalls();
        for (uint256 j; j < c.length; ++j) {
            vm.prank(agent);
            (bool ok, bytes memory ret) = address(wallet).call(c[j]);
            assertFalse(ok);
            assertEq(ret, abi.encodeWithSelector(AgentWallet.AgentExpired.selector, expiry));
        }
    }

    // W1.4 (demo scene 5)
    function test_W1_4_revokedAgentRejected() public {
        vm.expectEmit(true, false, false, false, address(wallet));
        emit AgentWallet.AgentRevoked(agent);
        vm.prank(owner);
        wallet.revokeAgent();
        assertEq(wallet.agent(), address(0));
        bytes[] memory c = _agentCalls();
        for (uint256 j; j < c.length; ++j) {
            vm.prank(agent);
            (bool ok, bytes memory ret) = address(wallet).call(c[j]);
            assertFalse(ok);
            assertEq(ret, abi.encodeWithSelector(AgentWallet.NotAgent.selector, agent));
        }
    }

    // W1.5
    function test_W1_5_pausedBlocksAgentNotOwner() public {
        uint256 id = _pay(payee, THRESHOLD + 1); // queue one item before pausing
        vm.prank(owner);
        wallet.pause();

        bytes[] memory c = _agentCalls();
        for (uint256 j; j < c.length; ++j) {
            vm.prank(agent);
            (bool ok, bytes memory ret) = address(wallet).call(c[j]);
            assertFalse(ok);
            assertEq(ret, abi.encodeWithSelector(Pausable.EnforcedPause.selector));
        }

        vm.startPrank(owner);
        wallet.approve(id);
        wallet.withdraw(address(usdc), owner, 1);
        wallet.setTokenPolicy(address(usdc), CAP, THRESHOLD);
        wallet.setManualAllow(address(echo), true);
        wallet.unpause();
        vm.stopPrank();
        assertEq(_pay(payee, 1), 0);
    }

    // W1.6
    function test_W1_6_ownerFunctionsRejectOthers() public {
        bytes[] memory c = _ownerCalls();
        address[2] memory callers = [agent, stranger];
        for (uint256 i; i < callers.length; ++i) {
            for (uint256 j; j < c.length; ++j) {
                vm.prank(callers[i]);
                (bool ok, bytes memory ret) = address(wallet).call(c[j]);
                assertFalse(ok);
                assertEq(ret, abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, callers[i]));
            }
        }
    }

    // W1.7
    function test_W1_7_setAgentValidation() public {
        vm.startPrank(owner);
        vm.expectRevert(AgentWallet.ZeroAddress.selector);
        wallet.setAgent(address(0), uint64(block.timestamp + 1));
        vm.expectRevert(abi.encodeWithSelector(AgentWallet.InvalidExpiry.selector, uint64(block.timestamp)));
        wallet.setAgent(stranger, uint64(block.timestamp));

        vm.expectEmit(true, false, false, true, address(wallet));
        emit AgentWallet.AgentSet(stranger, uint64(block.timestamp + 1 days));
        wallet.setAgent(stranger, uint64(block.timestamp + 1 days));
        vm.stopPrank();

        vm.prank(stranger);
        assertEq(wallet.pay(address(usdc), payee, 1, bytes32(0)), 0);
    }

    function test_constructorRejectsZeroRegistryOrAgent() public {
        vm.expectRevert(AgentWallet.ZeroAddress.selector);
        new AgentWallet(owner, IVerificationRegistry(address(0)), agent, uint64(block.timestamp + 1));
        vm.expectRevert(AgentWallet.ZeroAddress.selector);
        new AgentWallet(owner, registry, address(0), uint64(block.timestamp + 1));
    }

    function test_receivesEth() public {
        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(wallet).call{ value: 1 ether }("");
        assertTrue(ok);
        assertEq(address(wallet).balance, 1 ether);
    }

    function test_withdrawByOwner() public {
        vm.prank(owner);
        wallet.withdraw(address(usdc), owner, 5 * USDC_UNIT);
        assertEq(usdc.balanceOf(owner), 5 * USDC_UNIT);

        vm.deal(address(wallet), 1 ether);
        vm.prank(owner);
        wallet.withdraw(address(0), owner, 1 ether);
        assertEq(owner.balance, 1 ether);

        vm.expectRevert(AgentWallet.ZeroAddress.selector);
        vm.prank(owner);
        wallet.withdraw(address(usdc), address(0), 1);
    }
}
