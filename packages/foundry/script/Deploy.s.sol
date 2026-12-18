//SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import "./DeployHelpers.s.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { VerificationRegistry } from "../contracts/VerificationRegistry.sol";
import { DemoEscrow } from "../contracts/demo/DemoEscrow.sol";
import { FakeEscrow } from "../contracts/demo/FakeEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { MockUSDC } from "../test/mocks/Mocks.sol";

/// @notice Deploys Guardify and configures the demo policy (docs/demo-invoices.md §1):
///         USDC cap 20 / threshold 10, verifiers 2-of-3, agent valid until 5 Jan 2027, wallet funded with 60 USDC.
/// @dev The deployer is the owner. On Base Sepolia it uses the real test USDC and the team's public addresses;
///      on anvil it deploys a mock USDC and placeholder addresses. `RUN_ID` (env, optional) sets the escrows'
///      immutable run id, so each demo run has fresh, unverified code hashes.
contract DeployScript is ScaffoldETHDeploy {
    uint256 internal constant BASE_SEPOLIA = 84532;
    address internal constant BASE_SEPOLIA_USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    // Public addresses of the team's Base Sepolia keystores (docs/evidence.md).
    address internal constant AGENT = 0x8B60C18B2193B79655A5f7f1Df459F829c6909DC;
    address internal constant VERIFIER_1 = 0xF2a9F2443334CF5C38F1BE6e6e3B81056E8cF02F;
    address internal constant VERIFIER_2 = 0xEb6755393ac1bDf0C675F4aF45132223017B7388;
    address internal constant VERIFIER_3 = 0x3E60BF772052d213cb35541EaB153F85AE08a43c;

    uint64 internal constant AGENT_EXPIRY = 1_799_107_200; // 2027-01-05 00:00:00 UTC
    uint256 internal constant CAP = 20e6;
    uint256 internal constant THRESHOLD = 10e6;
    uint256 internal constant WALLET_FUNDING = 60e6;
    uint64 internal constant REFUND_DELAY = 1 days;
    uint8 internal constant QUORUM = 2;

    function run() external ScaffoldEthDeployerRunner {
        (address usdc, address agent, address[] memory verifiers) = _networkConfig();
        uint256 runId = vm.envOr("RUN_ID", block.timestamp);

        VerificationRegistry registry = new VerificationRegistry();
        AgentWallet wallet = new AgentWallet(deployer, registry, agent, AGENT_EXPIRY);
        wallet.setVerifiers(verifiers, QUORUM);
        wallet.setTokenPolicy(usdc, CAP, THRESHOLD);

        DemoEscrow escrow = new DemoEscrow(IERC20(usdc), runId, REFUND_DELAY);
        FakeEscrow fake = new FakeEscrow(IERC20(usdc), runId, REFUND_DELAY);

        require(IERC20(usdc).transfer(address(wallet), WALLET_FUNDING), "USDC funding failed");

        deployments.push(Deployment({ name: "VerificationRegistry", addr: address(registry) }));
        deployments.push(Deployment({ name: "AgentWallet", addr: address(wallet) }));
        deployments.push(Deployment({ name: "DemoEscrow", addr: address(escrow) }));
        deployments.push(Deployment({ name: "FakeEscrow", addr: address(fake) }));
    }

    function _networkConfig() internal returns (address usdc, address agent, address[] memory verifiers) {
        verifiers = new address[](3);
        if (block.chainid == BASE_SEPOLIA) {
            usdc = BASE_SEPOLIA_USDC;
            agent = AGENT;
            verifiers[0] = VERIFIER_1;
            verifiers[1] = VERIFIER_2;
            verifiers[2] = VERIFIER_3;
        } else {
            MockUSDC mock = new MockUSDC();
            mock.mint(deployer, 1_000e6);
            deployments.push(Deployment({ name: "MockUSDC", addr: address(mock) }));
            usdc = address(mock);
            agent = vm.addr(uint256(keccak256("guardify.local.agent")));
            for (uint256 i; i < 3; ++i) {
                verifiers[i] = vm.addr(uint256(keccak256(abi.encode("guardify.local.verifier", i))));
            }
        }
    }
}
