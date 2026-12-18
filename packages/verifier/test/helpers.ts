import { encodeAbiParameters, encodeEventTopics, type Hex } from "viem";
import { agentWalletEvents, erc20Events } from "../src/abi.js";

export const WALLET = "0xCb2af6F45D1884ef430b78C96486F78EA61EddBd" as Hex;
export const USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as Hex;
export const PAY_TO = "0xA5c0C9Eae9ee78D0e698C45dd6c013077c900380" as Hex;
export const OTHER = "0x000000000000000000000000000000000000bEEF" as Hex;
export const FEE = 100_000n;

export function paymentLog(o: { emitter?: Hex; token?: Hex; to?: Hex; amount?: bigint; memo: Hex }) {
  return {
    address: o.emitter ?? WALLET,
    topics: encodeEventTopics({
      abi: agentWalletEvents,
      eventName: "PaymentExecuted",
      args: { pendingId: 0n, token: o.token ?? USDC, to: o.to ?? PAY_TO },
    }) as [Hex, ...Hex[]],
    data: encodeAbiParameters(
      [{ type: "uint256" }, { type: "bytes32" }, { type: "uint8" }],
      [o.amount ?? FEE, o.memo, 0],
    ),
  };
}

export function transferLog(o: { emitter?: Hex; from?: Hex; to?: Hex; value?: bigint } = {}) {
  return {
    address: o.emitter ?? USDC,
    topics: encodeEventTopics({
      abi: erc20Events,
      eventName: "Transfer",
      args: { from: o.from ?? WALLET, to: o.to ?? PAY_TO },
    }) as [Hex, ...Hex[]],
    data: encodeAbiParameters([{ type: "uint256" }], [o.value ?? FEE]),
  };
}
