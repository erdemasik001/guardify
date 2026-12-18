import { parseAbi } from "viem";

// Minimal ABIs, written from packages/foundry/contracts. Errors are listed so reverts can be decoded.
export const walletAbi = parseAbi([
  "function pay(address token, address to, uint256 amount, bytes32 memo) returns (uint256)",
  "function executeWithToken(address target, address token, uint256 amount, bytes data) returns (bytes)",
  "function approve(uint256 id)",
  "function revokeAgent()",
  "function setAgent(address agent, uint64 expiry)",
  "function isAllowed(address target) view returns (bool ok, uint8 reason)",
  "function spentInWindow(address token) view returns (uint256)",
  "function tokenPolicy(address token) view returns (bool configured, uint192 dailyCap, uint256 approvalThreshold)",
  "function verifiers() view returns (address[])",
  "function quorum() view returns (uint8)",
  "function agent() view returns (address)",
  "function agentExpiry() view returns (uint64)",
  "function paused() view returns (bool)",
  "function registry() view returns (address)",
  "event PaymentExecuted(uint256 indexed pendingId, address indexed token, address indexed to, uint256 amount, bytes32 memo, uint8 kind)",
  "event PaymentQueued(uint256 indexed pendingId, address indexed token, address indexed to, uint256 amount, bytes32 memo)",
  "event PaymentApproved(uint256 indexed pendingId)",
  "event PaymentRejected(uint256 indexed pendingId)",
  "event CallExecuted(address indexed target, bytes32 codeHash, bytes4 selector, uint256 value, address token, uint256 amount)",
  "event AgentRevoked(address indexed agent)",
  "event AgentSet(address indexed agent, uint64 expiry)",
  "error NotAgent(address caller)",
  "error AgentExpired(uint64 expiry)",
  "error ZeroAddress()",
  "error ZeroAmount()",
  "error TokenNotConfigured(address token)",
  "error CapExceeded(address token, uint256 spent, uint256 amount, uint256 cap)",
  "error AboveThreshold(address token, uint256 amount, uint256 threshold)",
  "error TargetNotAllowed(address target, uint8 reason)",
  "error ForbiddenTarget(address target)",
  "error ForbiddenSelector(bytes4 selector)",
  "error PayeeNotAllowed(address payee)",
  "error PendingLimitReached()",
  "error PendingNotOpen(uint256 id)",
  "error PendingExpired(uint256 id)",
  "error EnforcedPause()",
  "error ReentrancyGuardReentrantCall()",
  "error OwnableUnauthorizedAccount(address account)",
  "error SafeERC20FailedOperation(address token)",
  "error FailedCall()",
  "error AddressEmptyCode(address target)",
  // DemoEscrow errors bubble up through executeWithToken
  "error InvalidDeposit()",
  "error InvoiceExists(bytes32 invoiceId)",
  "error UnknownInvoice(bytes32 invoiceId)",
  "error NotDepositor(address caller)",
  "error AlreadySettled(bytes32 invoiceId)",
  "error TooEarly(uint256 refundAfter)",
  // ERC20 (OZ 5) errors
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
]);

export const registryAbi = parseAbi([
  "function matchOf(bytes32 codeHash, address verifier) view returns ((uint8 verdict, uint8 flags, uint40 timestamp, bytes32 sourceHash))",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
]);

export const escrowAbi = parseAbi(["function deposit(bytes32 invoiceId, address payee, uint256 amount)"]);

/** AgentWallet.Reason */
export const REASONS = ["None", "ManualAllow", "Verified", "NoCode", "Flagged", "DelegatingCode", "BelowQuorum"] as const;
/** IVerificationRegistry.Verdict */
export const VERDICTS = ["None", "FullMatch", "PartialMatch", "Mismatch", "Flagged"] as const;
export const PAY_KINDS = ["Auto", "Approved", "Call"] as const;
