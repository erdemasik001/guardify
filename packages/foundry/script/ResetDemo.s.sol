//SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import { Script, console } from "forge-std/Script.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { DemoEscrow } from "../contracts/demo/DemoEscrow.sol";
import { FakeEscrow } from "../contracts/demo/FakeEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @notice Resets the demo between runs (docs/demo-invoices.md §6):
///         1. deploys a fresh DemoEscrow and FakeEscrow with a new runId, so both have new code hashes: the escrow
///            starts unverified and the verifiers' caches miss, so scenes 2 and 3 pay their fees again;
///         2. re-sets the agent if it was revoked (scene 5) or expired;
///         3. optionally sets the daily cap (CAP_USDC, in base units) for rehearsal days; put it back to 20e6 before
///            the recording and the pitch.
///         Afterwards run the verifier package's export-sources script to refresh data/sources/index.json.
///         Reads and updates `data/addresses.json` at the repository root (escrows and `resetBlock`, where the
///         dashboard's default view starts). Run as the owner.
contract ResetDemo is Script {
    string internal constant ADDRESSES = "../../data/addresses.json";
    uint64 internal constant AGENT_EXPIRY = 1_799_107_200; // 2027-01-05 00:00:00 UTC
    uint64 internal constant REFUND_DELAY = 1 days;
    uint256 internal constant THRESHOLD = 10e6; // approval threshold stays at 10 USDC

    function run() external {
        string memory json = vm.readFile(ADDRESSES);
        address usdc = vm.parseJsonAddress(json, ".usdc");
        AgentWallet wallet = AgentWallet(payable(vm.parseJsonAddress(json, ".wallet")));
        address agent = vm.parseJsonAddress(json, ".agent");
        uint256 runId = vm.envOr("RUN_ID", block.timestamp);

        vm.startBroadcast();
        DemoEscrow escrow = new DemoEscrow(IERC20(usdc), runId, REFUND_DELAY);
        FakeEscrow fake = new FakeEscrow(IERC20(usdc), runId, REFUND_DELAY);
        uint256 cap = vm.envOr("CAP_USDC", uint256(0));
        if (cap != 0) wallet.setTokenPolicy(usdc, cap, THRESHOLD);
        if (wallet.agent() != agent || wallet.agentExpiry() <= block.timestamp) {
            wallet.setAgent(agent, AGENT_EXPIRY);
        }
        vm.stopBroadcast();

        vm.writeJson(vm.toString(address(escrow)), ADDRESSES, ".demoEscrow");
        vm.writeJson(vm.toString(address(fake)), ADDRESSES, ".fakeEscrow");
        // the dashboard shows activity from this block on by default
        vm.writeJson(vm.toString(block.number), ADDRESSES, ".resetBlock");
        console.log("DemoEscrow", address(escrow), "runId", runId);
        console.log("FakeEscrow", address(fake));
    }
}
