// Minimal ABIs for the events and calls the verifier needs.
export const agentWalletEvents = [
  {
    type: "event",
    name: "PaymentExecuted",
    inputs: [
      { name: "pendingId", type: "uint256", indexed: true },
      { name: "token", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
      { name: "memo", type: "bytes32", indexed: false },
      { name: "kind", type: "uint8", indexed: false },
    ],
  },
] as const;

export const erc20Events = [
  {
    type: "event",
    name: "Transfer",
    inputs: [
      { name: "from", type: "address", indexed: true },
      { name: "to", type: "address", indexed: true },
      { name: "value", type: "uint256", indexed: false },
    ],
  },
] as const;

export const registryAbi = [
  {
    type: "function",
    name: "attest",
    stateMutability: "nonpayable",
    inputs: [
      { name: "codeHash", type: "bytes32" },
      { name: "subject", type: "address" },
      { name: "sourceHash", type: "bytes32" },
      { name: "verdict", type: "uint8" },
      { name: "flags", type: "uint8" },
      { name: "uri", type: "string" },
    ],
    outputs: [],
  },
] as const;

/** `IVerificationRegistry.Verdict` values. */
export const VERDICT_CODE = { FullMatch: 1, PartialMatch: 2, Mismatch: 3 } as const;
export type Verdict = keyof typeof VERDICT_CODE;

/** `VerificationRegistry.FLAG_DELEGATECALL`. */
export const FLAG_DELEGATECALL = 1;
