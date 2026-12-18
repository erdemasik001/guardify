// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { Test } from "forge-std/Test.sol";
import { AgentWallet } from "../contracts/AgentWallet.sol";
import { VerificationRegistry } from "../contracts/VerificationRegistry.sol";
import { IVerificationRegistry } from "../contracts/interfaces/IVerificationRegistry.sol";
import { DemoEscrow } from "../contracts/demo/DemoEscrow.sol";
import { FakeEscrow } from "../contracts/demo/FakeEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { MockUSDC, Echo, Puller } from "./mocks/Mocks.sol";

/// @dev Shared fixture (docs/test-matrix.md §0): owner, agent (expiry now + 30 days), stranger,
///      3 verifiers with k = 2, USDC cap 20 / threshold 10, wallet funded with 100 USDC.
abstract contract BaseTest is Test {
    uint256 internal constant USDC_UNIT = 1e6;
    uint256 internal constant CAP = 20 * USDC_UNIT;
    uint256 internal constant THRESHOLD = 10 * USDC_UNIT;
    uint256 internal constant T0 = 500_000 hours; // an hour boundary, far from 0

    address internal owner = makeAddr("owner");
    address internal agent = makeAddr("agent");
    address internal stranger = makeAddr("stranger");
    address internal payee = makeAddr("payee");
    address internal v1 = makeAddr("verifier1");
    address internal v2 = makeAddr("verifier2");
    address internal v3 = makeAddr("verifier3");
    address[] internal verifierSet;

    VerificationRegistry internal registry;
    AgentWallet internal wallet;
    MockUSDC internal usdc;
    DemoEscrow internal escrow;
    FakeEscrow internal fake;
    Echo internal echo;
    Puller internal puller;

    function setUp() public virtual {
        vm.warp(T0);
        registry = new VerificationRegistry();
        usdc = new MockUSDC();
        wallet = new AgentWallet(owner, registry, agent, uint64(block.timestamp + 30 days));

        verifierSet = [v1, v2, v3];
        vm.startPrank(owner);
        wallet.setVerifiers(verifierSet, 2);
        wallet.setTokenPolicy(address(usdc), CAP, THRESHOLD);
        vm.stopPrank();

        escrow = new DemoEscrow(IERC20(address(usdc)), 1, 1 days);
        vm.prank(makeAddr("attacker"));
        fake = new FakeEscrow(IERC20(address(usdc)), 1, 1 days);
        echo = new Echo();
        puller = new Puller();

        usdc.mint(address(wallet), 100 * USDC_UNIT);
    }

    // ───────────────────────────────────────────── helpers

    /// @dev The first `n` verifiers attest FullMatch for `target`'s code.
    function _verify(address target, uint256 n) internal {
        _attestBy(target, n, IVerificationRegistry.Verdict.FullMatch, 0);
    }

    function _attestBy(address target, uint256 n, IVerificationRegistry.Verdict verdict, uint8 flags) internal {
        address[3] memory vs = [v1, v2, v3];
        for (uint256 i; i < n; ++i) {
            _attest(vs[i], target, verdict, flags);
        }
    }

    function _attest(address verifier, address target, IVerificationRegistry.Verdict verdict, uint8 flags) internal {
        vm.prank(verifier);
        registry.attest(target.codehash, target, keccak256("metadata.json"), verdict, flags, "ipfs://sources");
    }

    function _pay(address to, uint256 amount) internal returns (uint256) {
        vm.prank(agent);
        return wallet.pay(address(usdc), to, amount, bytes32("memo"));
    }

    function _depositCall(bytes32 invoiceId, uint256 amount) internal view returns (bytes memory) {
        return abi.encodeCall(DemoEscrow.deposit, (invoiceId, payee, amount));
    }

    function _reasonOf(address target) internal view returns (bool ok, AgentWallet.Reason reason) {
        return wallet.isAllowed(target);
    }
}
