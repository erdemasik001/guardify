//SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import { Script, console } from "forge-std/Script.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { DemoEscrow } from "../contracts/demo/DemoEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Resets the demo between runs (docs/demo-invoices.md §6):
///         1. deploys a fresh DemoEscrow with a new runId, so it has a new code hash and starts unverified;
///         2. re-sets the agent if it was revoked (scene 5) or expired.
///         Reads and updates `data/addresses.json` at the repository root. Run as the owner.
contract ResetDemo is Script {
    string internal constant ADDRESSES = "../../data/addresses.json";
    uint64 internal constant AGENT_EXPIRY = 1_799_107_200; // 2027-01-05 00:00:00 UTC
    uint64 internal constant REFUND_DELAY = 1 days;

    function run() external {
        string memory json = vm.readFile(ADDRESSES);
        address usdc = vm.parseJsonAddress(json, ".usdc");
        AgentWallet wallet = AgentWallet(payable(vm.parseJsonAddress(json, ".wallet")));
        address agent = vm.parseJsonAddress(json, ".agent");
        uint256 runId = vm.envOr("RUN_ID", block.timestamp);

        vm.startBroadcast();
        DemoEscrow escrow = new DemoEscrow(IERC20(usdc), runId, REFUND_DELAY);
        if (wallet.agent() != agent || wallet.agentExpiry() <= block.timestamp) {
            wallet.setAgent(agent, AGENT_EXPIRY);
        }
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(escrow)), ADDRESSES, ".demoEscrow");
        console.log("DemoEscrow", address(escrow), "runId", runId);
    }
}
