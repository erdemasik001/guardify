// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { Test, console } from "forge-std/Test.sol";
import { AgentWallet } from "../../contracts/AgentWallet.sol";
import { VerificationRegistry } from "../../contracts/VerificationRegistry.sol";
import { IVerificationRegistry } from "../../contracts/interfaces/IVerificationRegistry.sol";
import { DemoEscrow } from "../../contracts/demo/DemoEscrow.sol";
import { FakeEscrow } from "../../contracts/demo/FakeEscrow.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { MockUSDC, Echo, Puller } from "../mocks/Mocks.sol";

/// @dev Drives the wallet as agent, owner, verifiers and an attacker, and keeps ghost state for I1–I4.
contract WalletHandler is Test {
    uint256 internal constant CAP = 20e6;
    uint256 internal constant THRESHOLD = 10e6;

    AgentWallet public wallet;
    VerificationRegistry public registry;
    MockUSDC public usdc;
    address public owner;
    address public agent;
    address public payee;
    address[3] public verifiers;
    address[] public contractTargets; // escrow, fake, puller, echo

    mapping(uint256 hour => uint256 amount) public autoSpentInHour; // I1
    uint256 public firewallViolations; // I3
    uint256 public ghostOpenPending; // I4
    uint256[] public pendingIds;
    // coverage counters: prove the success paths are reached, not only reverts
    uint256 public okAutoPays;
    uint256 public okQueued;
    uint256 public okTokenCalls;
    uint256 public okCalls;
    uint256 public okApprovals;
    uint256 internal invoiceNonce;

    constructor(
        AgentWallet wallet_,
        VerificationRegistry registry_,
        MockUSDC usdc_,
        address owner_,
        address agent_,
        address[3] memory verifiers_,
        address[] memory targets_
    ) {
        wallet = wallet_;
        registry = registry_;
        usdc = usdc_;
        owner = owner_;
        agent = agent_;
        verifiers = verifiers_;
        contractTargets = targets_;
        payee = makeAddr("inv-payee");
    }

    // ───────────────────────────────────────── helpers

    /// @dev Independent re-implementation of the firewall rule (manualAllow is never set by this handler).
    function _quorumOk(address target) internal view returns (bool) {
        bytes32 h = target.codehash;
        uint256 matches;
        for (uint256 i; i < 3; ++i) {
            if (registry.isFlagged(h, verifiers[i])) return false;
            IVerificationRegistry.MatchRecord memory m = registry.matchOf(h, verifiers[i]);
            if (
                m.verdict == IVerificationRegistry.Verdict.FullMatch
                    || m.verdict == IVerificationRegistry.Verdict.PartialMatch
            ) {
                if (m.flags & 1 != 0) return false;
                matches++;
            }
        }
        return matches >= wallet.quorum();
    }

    function _target(uint256 seed) internal view returns (address) {
        return contractTargets[seed % contractTargets.length];
    }

    function _recordAuto(uint256 amount) internal {
        autoSpentInHour[block.timestamp / 1 hours] += amount;
    }

    // ───────────────────────────────────────── agent

    function pay(uint256 amountSeed, uint256 toSeed) external {
        uint256 amount = bound(amountSeed, 1, 15e6);
        address to = toSeed % 3 == 0 ? payee : _target(toSeed);
        bool okBefore = to.code.length == 0 || _quorumOk(to);
        vm.prank(agent);
        try wallet.pay(address(usdc), to, amount, bytes32(0)) returns (uint256 id) {
            if (!okBefore) firewallViolations++;
            if (id == 0) {
                okAutoPays++;
                _recordAuto(amount);
            } else {
                okQueued++;
                ghostOpenPending++;
                pendingIds.push(id);
            }
        } catch { }
    }

    function executeWithToken(uint256 amountSeed, uint256 targetSeed, uint256 pullSeed) external {
        uint256 amount = bound(amountSeed, 1, THRESHOLD);
        address target = _target(targetSeed);
        bytes memory data;
        if (target == contractTargets[0] || target == contractTargets[1]) {
            data = abi.encodeCall(DemoEscrow.deposit, (bytes32(++invoiceNonce), payee, amount));
        } else if (target == contractTargets[2]) {
            data = abi.encodeCall(Puller.pull, (IERC20(address(usdc)), bound(pullSeed, 0, amount + 1)));
        } else {
            data = abi.encodeWithSignature("ping()");
        }
        bool okBefore = _quorumOk(target);
        vm.prank(agent);
        try wallet.executeWithToken(target, address(usdc), amount, data) {
            if (!okBefore) firewallViolations++;
            okTokenCalls++;
            _recordAuto(amount);
        } catch { }
    }

    function execute(uint256 targetSeed) external {
        address target = _target(targetSeed);
        bool okBefore = _quorumOk(target);
        vm.prank(agent);
        try wallet.execute(target, 0, abi.encodeWithSignature("ping()")) {
            if (!okBefore) firewallViolations++;
            okCalls++;
        } catch { }
    }

    // ───────────────────────────────────────── owner

    function approve(uint256 idSeed) external {
        if (pendingIds.length == 0) return;
        uint256 id = pendingIds[idSeed % pendingIds.length];
        vm.prank(owner);
        try wallet.approve(id) {
            okApprovals++;
            ghostOpenPending--;
        } catch { }
    }

    function reject(uint256 idSeed) external {
        if (pendingIds.length == 0) return;
        uint256 id = pendingIds[idSeed % pendingIds.length];
        vm.prank(owner);
        try wallet.reject(id) {
            ghostOpenPending--;
        } catch { }
    }

    // ───────────────────────────────────────── verifiers / attacker

    function attest(uint256 verifierSeed, uint256 targetSeed, uint256 verdictSeed, bool delegating) external {
        address target = _target(targetSeed);
        address v = verifierSeed % 4 == 3 ? makeAddr("attacker") : verifiers[verifierSeed % 3];
        IVerificationRegistry.Verdict verdict = IVerificationRegistry.Verdict(1 + verdictSeed % 4);
        vm.prank(v);
        registry.attest(target.codehash, target, bytes32(0), verdict, delegating ? 1 : 0, "");
    }

    /// @dev Two trusted verifiers match the target, so the success paths are exercised too.
    function verifyQuorum(uint256 targetSeed) external {
        address target = _target(targetSeed);
        for (uint256 i; i < 2; ++i) {
            vm.prank(verifiers[i]);
            registry.attest(target.codehash, target, bytes32(0), IVerificationRegistry.Verdict.FullMatch, 0, "");
        }
    }

    function clear(uint256 verifierSeed, uint256 targetSeed) external {
        vm.prank(verifiers[verifierSeed % 3]);
        registry.clear(_target(targetSeed).codehash);
    }

    function warp(uint256 secondsSeed) external {
        vm.warp(block.timestamp + bound(secondsSeed, 1, 8 hours));
    }

    function contractTargetsLength() external view returns (uint256) {
        return contractTargets.length;
    }
}

/// @dev docs/test-matrix.md §9 (I1–I4).
contract WalletInvariants is Test {
    WalletHandler internal handler;
    AgentWallet internal wallet;
    MockUSDC internal usdc;

    function setUp() public {
        vm.warp(500_000 hours);
        address owner = makeAddr("owner");
        address agent = makeAddr("agent");
        address[3] memory vs = [makeAddr("v1"), makeAddr("v2"), makeAddr("v3")];

        VerificationRegistry registry = new VerificationRegistry();
        usdc = new MockUSDC();
        wallet = new AgentWallet(owner, registry, agent, uint64(block.timestamp + 3650 days));
        address[] memory trusted = new address[](3);
        trusted[0] = vs[0];
        trusted[1] = vs[1];
        trusted[2] = vs[2];
        vm.startPrank(owner);
        wallet.setVerifiers(trusted, 2);
        wallet.setTokenPolicy(address(usdc), 20e6, 10e6);
        vm.stopPrank();
        usdc.mint(address(wallet), 1_000_000e6);

        address[] memory targets = new address[](4);
        targets[0] = address(new DemoEscrow(IERC20(address(usdc)), 1, 1 days));
        targets[1] = address(new FakeEscrow(IERC20(address(usdc)), 1, 1 days));
        targets[2] = address(new Puller());
        targets[3] = address(new Echo());

        handler = new WalletHandler(wallet, registry, usdc, owner, agent, vs, targets);
        targetContract(address(handler));
    }

    /// I1: auto-executed spend in the current window ≤ cap, and the wallet's own total matches the ghost total.
    function invariant_I1_windowSpendWithinCap() public view {
        uint256 hourNow = block.timestamp / 1 hours;
        uint256 sum;
        for (uint256 i; i < 24; ++i) {
            sum += handler.autoSpentInHour(hourNow - i);
        }
        assertLe(sum, 20e6);
        assertEq(wallet.spentInWindow(address(usdc)), sum);
    }

    /// I2: no allowance survives a transaction.
    function invariant_I2_allowanceAlwaysZero() public view {
        uint256 n = handler.contractTargetsLength();
        for (uint256 i; i < n; ++i) {
            assertEq(usdc.allowance(address(wallet), handler.contractTargets(i)), 0);
        }
    }

    /// I3: no successful call or contract payment to a target below quorum.
    function invariant_I3_noCallBelowQuorum() public view {
        assertEq(handler.firewallViolations(), 0);
    }

    /// I4: at most 20 open pending payments, and the wallet's counter matches the ghost.
    function invariant_I4_pendingBounded() public view {
        assertLe(wallet.openPendingCount(), 20);
        assertEq(wallet.openPendingCount(), handler.ghostOpenPending());
    }

    function afterInvariant() external view {
        console.log("auto pays", handler.okAutoPays(), "queued", handler.okQueued());
        console.log("token calls", handler.okTokenCalls(), "calls", handler.okCalls());
        console.log("approvals", handler.okApprovals());
    }
}
