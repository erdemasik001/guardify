import { decodeEventLog, getAddress, type Hex, type Log } from "viem";
import { agentWalletEvents, erc20Events } from "./abi.js";

export interface PaymentTerms {
  wallet: Hex; // the AgentWallet named in the request
  requestId: Hex; // bytes32 memo
  token: Hex; // USDC
  payTo: Hex;
  fee: bigint;
  expiresAt: number; // unix seconds
}

export interface ReceiptLike {
  status: "success" | "reverted";
  logs: Pick<Log, "address" | "topics" | "data">[];
}

export const GRACE_SECONDS = 5 * 60;

export type PaymentCheck =
  | { ok: true }
  | {
      ok: false;
      check: "tx_reverted" | "payment_event_missing" | "usdc_transfer_missing" | "paid_too_late";
    };

const same = (a: string, b: string) => getAddress(a) === getAddress(b);

/**
 * docs/verifier-api.md §3: in ONE receipt, require
 *   1. status success,
 *   2. PaymentExecuted emitted by `wallet` with memo == requestId, token == USDC, to == payTo, amount ≥ fee,
 *   3. a USDC Transfer(wallet → payTo, value ≥ fee) emitted by the USDC contract itself,
 *   4. block timestamp ≤ expiresAt + grace.
 * Rule 3 is the real proof: a fake contract can emit a fake PaymentExecuted, not a USDC Transfer.
 * Tx reuse (rule 5) is checked by the caller, which owns the store.
 */
export function checkPayment(receipt: ReceiptLike, blockTimestamp: number, t: PaymentTerms): PaymentCheck {
  if (receipt.status !== "success") return { ok: false, check: "tx_reverted" };

  const paid = receipt.logs.some(log => {
    if (!same(log.address, t.wallet)) return false;
    try {
      const ev = decodeEventLog({ abi: agentWalletEvents, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      return (
        ev.eventName === "PaymentExecuted" &&
        ev.args.memo.toLowerCase() === t.requestId.toLowerCase() &&
        same(ev.args.token, t.token) &&
        same(ev.args.to, t.payTo) &&
        ev.args.amount >= t.fee
      );
    } catch {
      return false;
    }
  });
  if (!paid) return { ok: false, check: "payment_event_missing" };

  const transferred = receipt.logs.some(log => {
    if (!same(log.address, t.token)) return false;
    try {
      const ev = decodeEventLog({ abi: erc20Events, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      return ev.eventName === "Transfer" && same(ev.args.from, t.wallet) && same(ev.args.to, t.payTo) && ev.args.value >= t.fee;
    } catch {
      return false;
    }
  });
  if (!transferred) return { ok: false, check: "usdc_transfer_missing" };

  if (blockTimestamp > t.expiresAt + GRACE_SECONDS) return { ok: false, check: "paid_too_late" };
  return { ok: true };
}
