// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Pausable } from "@openzeppelin/contracts/utils/Pausable.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { Address } from "@openzeppelin/contracts/utils/Address.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { IVerificationRegistry } from "./interfaces/IVerificationRegistry.sol";

/// @title AgentWallet
/// @notice Holds an AI agent's funds and enforces the owner's policy on every payment and call:
///         a rolling daily cap, human approval above a threshold, and a verified-code firewall
///         (the wallet only calls code that k of its n trusted verifiers matched to published source).
/// @dev Rules W1–W9 and decisions D2–D7 are in docs/architecture.md §4.2 and §8.
///      Blocked attempts revert with a custom error that names the reason (D7).
contract AgentWallet is Ownable, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ─────────────────────────────────────────────────────────── types

    /// @notice Why `isAllowed` allowed or denied a target.
    enum Reason {
        None,
        ManualAllow,
        Verified,
        NoCode,
        Flagged,
        DelegatingCode,
        BelowQuorum
    }

    enum PayKind {
        Auto,
        Approved,
        Call
    }

    enum PendingStatus {
        None,
        Open,
        Approved,
        Rejected
    }

    struct TokenPolicy {
        bool configured;
        uint192 dailyCap;
        uint256 approvalThreshold;
    }

    struct PendingPayment {
        address token;
        address to;
        uint256 amount;
        bytes32 memo;
        uint64 createdAt;
        PendingStatus status;
    }

    /// @dev One hour of spend in the 24-slot ring buffer (D2).
    struct Bucket {
        uint64 hour;
        uint192 amount;
    }

    // ─────────────────────────────────────────────────────────── constants

    address public constant NATIVE = address(0);
    uint8 public constant FLAG_DELEGATECALL = 1 << 0;
    uint256 public constant MAX_VERIFIERS = 10;
    uint256 public constant MAX_OPEN_PENDING = 20;
    uint256 public constant PENDING_TTL = 7 days;
    uint256 public constant WINDOW_HOURS = 24;

    // Asset-moving selectors that `execute` / `executeWithToken` refuse as calldata (W5).
    // Values are checked against their signatures in test/AgentWallet.Execute.t.sol.
    bytes4 internal constant SEL_TRANSFER = 0xa9059cbb; // transfer(address,uint256)
    bytes4 internal constant SEL_TRANSFER_FROM = 0x23b872dd; // transferFrom(address,address,uint256)
    bytes4 internal constant SEL_APPROVE = 0x095ea7b3; // approve(address,uint256)
    bytes4 internal constant SEL_INCREASE_ALLOWANCE = 0x39509351; // increaseAllowance(address,uint256)
    bytes4 internal constant SEL_SET_APPROVAL_FOR_ALL = 0xa22cb465; // setApprovalForAll(address,bool)
    bytes4 internal constant SEL_SAFE_TRANSFER_FROM_721 = 0x42842e0e; // safeTransferFrom(address,address,uint256)
    bytes4 internal constant SEL_SAFE_TRANSFER_FROM_721_DATA = 0xb88d4fde; // safeTransferFrom(address,address,uint256,bytes)
    bytes4 internal constant SEL_SAFE_TRANSFER_FROM_1155 = 0xf242432a; // safeTransferFrom(address,address,uint256,uint256,bytes)
    bytes4 internal constant SEL_SAFE_BATCH_TRANSFER_FROM = 0x2eb2c2d6; // safeBatchTransferFrom(address,address,uint256[],uint256[],bytes)
    bytes4 internal constant SEL_PERMIT = 0xd505accf; // permit(address,address,uint256,uint256,uint8,bytes32,bytes32)

    // ─────────────────────────────────────────────────────────── state

    IVerificationRegistry public immutable registry;

    address public agent;
    uint64 public agentExpiry;

    mapping(address token => TokenPolicy) public tokenPolicy;
    /// @notice Tokens that ever had a policy. They can never be a call target (W5).
    mapping(address token => bool) public isPolicyToken;
    mapping(address token => Bucket[WINDOW_HOURS]) internal _buckets;

    address[] internal _verifiers;
    uint8 public quorum;
    mapping(address target => bool) public manualAllow;
    bool public allowDelegatecallCode;

    bool public payeeAllowlistEnabled;
    mapping(address payee => bool) public payeeAllow;

    mapping(uint256 id => PendingPayment) internal _pending;
    uint256 public nextPendingId = 1;
    uint256 public openPendingCount;

    // ─────────────────────────────────────────────────────────── events

    event PaymentExecuted(
        uint256 indexed pendingId, address indexed token, address indexed to, uint256 amount, bytes32 memo, PayKind kind
    );
    event PaymentQueued(
        uint256 indexed pendingId, address indexed token, address indexed to, uint256 amount, bytes32 memo
    );
    event PaymentApproved(uint256 indexed pendingId);
    event PaymentRejected(uint256 indexed pendingId);
    event CallExecuted(
        address indexed target, bytes32 codeHash, bytes4 selector, uint256 value, address token, uint256 amount
    );
    event TokenPolicySet(address indexed token, uint256 dailyCap, uint256 approvalThreshold);
    event VerifiersSet(address[] verifiers, uint8 quorum);
    event ManualAllowSet(address indexed target, bool allowed);
    event DelegatecallCodeAllowed(bool allowed);
    event PayeeAllowlistSet(bool enabled);
    event PayeeSet(address indexed payee, bool allowed);
    event AgentSet(address indexed agent, uint64 expiry);
    event AgentRevoked(address indexed agent);
    event Withdrawn(address indexed token, address indexed to, uint256 amount);

    // ─────────────────────────────────────────────────────────── errors

    error NotAgent(address caller);
    error AgentExpired(uint64 expiry);
    error ZeroAddress();
    error ZeroAmount();
    error TokenNotConfigured(address token);
    error CapExceeded(address token, uint256 spent, uint256 amount, uint256 cap);
    error AboveThreshold(address token, uint256 amount, uint256 threshold);
    error TargetNotAllowed(address target, Reason reason);
    error ForbiddenTarget(address target);
    error ForbiddenSelector(bytes4 selector);
    error PayeeNotAllowed(address payee);
    error PendingLimitReached();
    error PendingNotOpen(uint256 id);
    error PendingExpired(uint256 id);
    error InvalidVerifiers();
    error InvalidQuorum(uint8 quorum, uint256 verifiers);
    error InvalidPolicy(uint256 dailyCap, uint256 approvalThreshold);
    error InvalidExpiry(uint64 expiry);

    // ─────────────────────────────────────────────────────────── setup

    constructor(address owner_, IVerificationRegistry registry_, address agent_, uint64 agentExpiry_) Ownable(owner_) {
        if (address(registry_) == address(0)) revert ZeroAddress();
        registry = registry_;
        _setAgent(agent_, agentExpiry_);
    }

    receive() external payable { }

    // ─────────────────────────────────────────────────────────── modifiers

    /// @dev W1: only the current, unexpired agent, and only while not paused.
    modifier onlyAgent() {
        if (msg.sender != agent) revert NotAgent(msg.sender);
        if (block.timestamp >= agentExpiry) revert AgentExpired(agentExpiry);
        _requireNotPaused();
        _;
    }

    // ─────────────────────────────────────────────────────────── agent

    /// @notice Pay `amount` of `token` (address(0) = ETH) to `to`.
    /// @return pendingId 0 if executed now; otherwise the id of the queued payment awaiting the owner (W4).
    function pay(address token, address to, uint256 amount, bytes32 memo)
        external
        nonReentrant
        onlyAgent
        returns (uint256 pendingId)
    {
        if (amount == 0) revert ZeroAmount();
        TokenPolicy memory policy = _policyOf(token);
        _checkPayee(to);

        if (amount > policy.approvalThreshold) {
            if (openPendingCount >= MAX_OPEN_PENDING) revert PendingLimitReached();
            pendingId = nextPendingId++;
            openPendingCount++;
            _pending[pendingId] = PendingPayment({
                token: token,
                to: to,
                amount: amount,
                memo: memo,
                // forge-lint: disable-next-line(unsafe-typecast)
                createdAt: uint64(block.timestamp),
                status: PendingStatus.Open
            });
            emit PaymentQueued(pendingId, token, to, amount, memo);
            return pendingId;
        }

        _recordSpend(token, policy, amount);
        emit PaymentExecuted(0, token, to, amount, memo, PayKind.Auto);
        _transferOut(token, to, amount);
        return 0;
    }

    /// @notice Call a verified contract, optionally with ETH.
    function execute(address target, uint256 value, bytes calldata data)
        external
        nonReentrant
        onlyAgent
        returns (bytes memory result)
    {
        bytes4 selector = _checkCallTarget(target, data);
        if (value > 0) {
            TokenPolicy memory policy = _policyOf(NATIVE); // W7
            if (value > policy.approvalThreshold) revert AboveThreshold(NATIVE, value, policy.approvalThreshold);
            _recordSpend(NATIVE, policy, value);
            emit PaymentExecuted(0, NATIVE, target, value, bytes32(0), PayKind.Call);
        }
        emit CallExecuted(target, target.codehash, selector, value, NATIVE, 0);
        result = Address.functionCallWithValue(target, data, value);
    }

    /// @notice Call a verified contract that pulls up to `amount` of `token` from this wallet.
    /// @dev W6: the allowance exists only for the duration of the call and is reset to 0 afterwards.
    function executeWithToken(address target, address token, uint256 amount, bytes calldata data)
        external
        nonReentrant
        onlyAgent
        returns (bytes memory result)
    {
        if (token == NATIVE) revert TokenNotConfigured(token);
        if (amount == 0) revert ZeroAmount();
        TokenPolicy memory policy = _policyOf(token);
        if (amount > policy.approvalThreshold) revert AboveThreshold(token, amount, policy.approvalThreshold);
        bytes4 selector = _checkCallTarget(target, data);

        _recordSpend(token, policy, amount);
        emit PaymentExecuted(0, token, target, amount, bytes32(0), PayKind.Call);
        emit CallExecuted(target, target.codehash, selector, 0, token, amount);

        IERC20(token).forceApprove(target, amount);
        result = Address.functionCall(target, data);
        IERC20(token).forceApprove(target, 0);
    }

    // ─────────────────────────────────────────────────────────── owner: approvals

    /// @notice Approve a queued payment. Approved payments do not count against the agent's cap (D3).
    function approve(uint256 id) external nonReentrant onlyOwner {
        PendingPayment storage p = _pending[id];
        if (p.status != PendingStatus.Open) revert PendingNotOpen(id);
        if (block.timestamp > uint256(p.createdAt) + PENDING_TTL) revert PendingExpired(id);
        _checkPayee(p.to); // W8: the recipient is checked again at approval time

        p.status = PendingStatus.Approved;
        openPendingCount--;
        emit PaymentApproved(id);
        emit PaymentExecuted(id, p.token, p.to, p.amount, p.memo, PayKind.Approved);
        _transferOut(p.token, p.to, p.amount);
    }

    /// @notice Reject a queued payment, including an expired one.
    function reject(uint256 id) external onlyOwner {
        PendingPayment storage p = _pending[id];
        if (p.status != PendingStatus.Open) revert PendingNotOpen(id);
        p.status = PendingStatus.Rejected;
        openPendingCount--;
        emit PaymentRejected(id);
    }

    // ─────────────────────────────────────────────────────────── owner: policy

    function setTokenPolicy(address token, uint256 dailyCap, uint256 approvalThreshold) external onlyOwner {
        if (approvalThreshold > dailyCap || dailyCap > type(uint192).max) {
            revert InvalidPolicy(dailyCap, approvalThreshold);
        }
        tokenPolicy[token] = TokenPolicy({
            configured: true,
            // forge-lint: disable-next-line(unsafe-typecast)
            dailyCap: uint192(dailyCap), // checked ≤ type(uint192).max above
            approvalThreshold: approvalThreshold
        });
        if (token != NATIVE) isPolicyToken[token] = true;
        emit TokenPolicySet(token, dailyCap, approvalThreshold);
    }

    /// @notice Set the trusted verifiers and the quorum k (1 ≤ k ≤ n ≤ 10, no duplicates, no zero address).
    function setVerifiers(address[] calldata verifiers_, uint8 quorum_) external onlyOwner {
        uint256 n = verifiers_.length;
        if (n == 0 || n > MAX_VERIFIERS) revert InvalidVerifiers();
        if (quorum_ == 0 || quorum_ > n) revert InvalidQuorum(quorum_, n);
        for (uint256 i; i < n; ++i) {
            if (verifiers_[i] == address(0)) revert InvalidVerifiers();
            for (uint256 j; j < i; ++j) {
                if (verifiers_[j] == verifiers_[i]) revert InvalidVerifiers();
            }
        }
        _verifiers = verifiers_;
        quorum = quorum_;
        emit VerifiersSet(verifiers_, quorum_);
    }

    function setManualAllow(address target, bool allowed) external onlyOwner {
        manualAllow[target] = allowed;
        emit ManualAllowSet(target, allowed);
    }

    /// @notice D4 override: allow code that a verifier flagged as containing DELEGATECALL. Default false.
    function setAllowDelegatecallCode(bool allowed) external onlyOwner {
        allowDelegatecallCode = allowed;
        emit DelegatecallCodeAllowed(allowed);
    }

    function setPayeeAllowlist(bool enabled) external onlyOwner {
        payeeAllowlistEnabled = enabled;
        emit PayeeAllowlistSet(enabled);
    }

    function setPayee(address payee, bool allowed) external onlyOwner {
        payeeAllow[payee] = allowed;
        emit PayeeSet(payee, allowed);
    }

    function setAgent(address agent_, uint64 expiry) external onlyOwner {
        _setAgent(agent_, expiry);
    }

    function revokeAgent() external onlyOwner {
        address old = agent;
        agent = address(0);
        agentExpiry = 0;
        emit AgentRevoked(old);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Owner withdrawal. Works while paused.
    function withdraw(address token, address to, uint256 amount) external nonReentrant onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        emit Withdrawn(token, to, amount);
        _transferOut(token, to, amount);
    }

    // ─────────────────────────────────────────────────────────── views

    /// @notice The firewall: may this wallet call or pay `target`?
    function isAllowed(address target) public view returns (bool ok, Reason reason) {
        if (manualAllow[target]) return (true, Reason.ManualAllow);

        bytes32 h = target.codehash;
        if (h == bytes32(0) || h == keccak256("")) return (false, Reason.NoCode);

        uint256 n = _verifiers.length; // ≤ MAX_VERIFIERS
        uint256 matches = 0;
        bool delegating = false;
        for (uint256 i; i < n; ++i) {
            address v = _verifiers[i];
            if (registry.isFlagged(h, v)) return (false, Reason.Flagged);
            IVerificationRegistry.MatchRecord memory m = registry.matchOf(h, v);
            if (
                m.verdict == IVerificationRegistry.Verdict.FullMatch
                    || m.verdict == IVerificationRegistry.Verdict.PartialMatch
            ) {
                matches++;
                if (m.flags & FLAG_DELEGATECALL != 0) delegating = true;
            }
        }
        if (delegating && !allowDelegatecallCode) return (false, Reason.DelegatingCode);
        if (quorum != 0 && matches >= quorum) return (true, Reason.Verified);
        return (false, Reason.BelowQuorum);
    }

    /// @notice Automatically executed spend of `token` in the current 24-hour window.
    function spentInWindow(address token) public view returns (uint256 total) {
        uint256 hourNow = block.timestamp / 1 hours;
        Bucket[WINDOW_HOURS] storage b = _buckets[token];
        for (uint256 i; i < WINDOW_HOURS; ++i) {
            if (hourNow - b[i].hour < WINDOW_HOURS) total += b[i].amount;
        }
    }

    function pending(uint256 id) external view returns (PendingPayment memory) {
        return _pending[id];
    }

    function verifiers() external view returns (address[] memory) {
        return _verifiers;
    }

    // ─────────────────────────────────────────────────────────── internal

    function _setAgent(address agent_, uint64 expiry) internal {
        if (agent_ == address(0)) revert ZeroAddress();
        if (expiry <= block.timestamp) revert InvalidExpiry(expiry);
        agent = agent_;
        agentExpiry = expiry;
        emit AgentSet(agent_, expiry);
    }

    function _policyOf(address token) internal view returns (TokenPolicy memory policy) {
        policy = tokenPolicy[token];
        if (!policy.configured) revert TokenNotConfigured(token);
    }

    /// @dev W2 + optional payee allowlist. Contract payees must pass the firewall.
    function _checkPayee(address to) internal view {
        if (to == address(0)) revert ZeroAddress();
        if (to == address(this)) revert ForbiddenTarget(to);
        if (payeeAllowlistEnabled && !payeeAllow[to]) revert PayeeNotAllowed(to);
        if (to.code.length > 0) {
            (bool ok, Reason reason) = isAllowed(to);
            if (!ok) revert TargetNotAllowed(to, reason);
        }
    }

    /// @dev W5: the target must be verified code, not this wallet, not a policy token, and the calldata must not
    ///      start with an asset-moving selector.
    function _checkCallTarget(address target, bytes calldata data) internal view returns (bytes4 selector) {
        if (target == address(this) || isPolicyToken[target]) revert ForbiddenTarget(target);
        if (data.length >= 4) {
            selector = bytes4(data[:4]);
            if (_isAssetSelector(selector)) revert ForbiddenSelector(selector);
        }
        (bool ok, Reason reason) = isAllowed(target);
        if (!ok) revert TargetNotAllowed(target, reason);
    }

    function _isAssetSelector(bytes4 s) internal pure returns (bool) {
        return s == SEL_TRANSFER || s == SEL_TRANSFER_FROM || s == SEL_APPROVE || s == SEL_INCREASE_ALLOWANCE
            || s == SEL_SET_APPROVAL_FOR_ALL || s == SEL_SAFE_TRANSFER_FROM_721 || s == SEL_SAFE_TRANSFER_FROM_721_DATA
            || s == SEL_SAFE_TRANSFER_FROM_1155 || s == SEL_SAFE_BATCH_TRANSFER_FROM || s == SEL_PERMIT;
    }

    /// @dev W3 / D2: 24 one-hour buckets. A spend counts for the hour it happens in and the 23 hours after it.
    function _recordSpend(address token, TokenPolicy memory policy, uint256 amount) internal {
        uint256 spent = spentInWindow(token);
        if (spent + amount > policy.dailyCap) revert CapExceeded(token, spent, amount, policy.dailyCap);

        uint256 hourNow = block.timestamp / 1 hours;
        Bucket storage bucket = _buckets[token][hourNow % WINDOW_HOURS];
        if (bucket.hour != hourNow) {
            // forge-lint: disable-next-line(unsafe-typecast)
            bucket.hour = uint64(hourNow);
            // forge-lint: disable-next-line(unsafe-typecast)
            bucket.amount = uint192(amount); // amount ≤ dailyCap ≤ type(uint192).max
        } else {
            // forge-lint: disable-next-line(unsafe-typecast)
            bucket.amount += uint192(amount); // sum ≤ dailyCap
        }
    }

    function _transferOut(address token, address to, uint256 amount) internal {
        if (token == NATIVE) Address.sendValue(payable(to), amount);
        else IERC20(token).safeTransfer(to, amount);
    }
}
