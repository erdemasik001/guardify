import { describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { checkPayment, GRACE_SECONDS } from "../src/payment.js";
import { FEE, OTHER, PAY_TO, USDC, WALLET, paymentLog, transferLog } from "./helpers.js";

const memo = `0x${"ab".repeat(32)}` as Hex;
const terms = { wallet: WALLET, requestId: memo, token: USDC, payTo: PAY_TO, fee: FEE, expiresAt: 1_000 };
const ok = (logs: ReturnType<typeof paymentLog>[]) => checkPayment({ status: "success", logs }, 900, terms);

describe("payment check (verifier-api §3)", () => {
  it("accepts PaymentExecuted + USDC Transfer in one receipt", () => {
    expect(ok([paymentLog({ memo }), transferLog()])).toEqual({ ok: true });
  });

  it("rejects a reverted tx", () => {
    expect(checkPayment({ status: "reverted", logs: [] }, 900, terms)).toEqual({ ok: false, check: "tx_reverted" });
  });

  it.each([
    ["wrong memo", paymentLog({ memo: `0x${"cd".repeat(32)}` })],
    ["wrong payTo", paymentLog({ memo, to: OTHER })],
    ["fee too low", paymentLog({ memo, amount: FEE - 1n })],
    ["wrong token", paymentLog({ memo, token: OTHER })],
    ["emitted by another contract", paymentLog({ memo, emitter: OTHER })],
  ])("rejects PaymentExecuted with %s", (_, log) => {
    expect(ok([log, transferLog()])).toEqual({ ok: false, check: "payment_event_missing" });
  });

  it.each([
    ["no Transfer at all", []],
    ["a fake Transfer from another contract", [transferLog({ emitter: OTHER })]],
    ["a Transfer to someone else", [transferLog({ to: OTHER })]],
    ["a Transfer from another sender", [transferLog({ from: OTHER })]],
    ["a Transfer below the fee", [transferLog({ value: FEE - 1n })]],
  ])("rejects a fake PaymentExecuted with %s", (_, transfers) => {
    expect(ok([paymentLog({ memo }), ...transfers])).toEqual({ ok: false, check: "usdc_transfer_missing" });
  });

  it("allows the grace period, then rejects late payments", () => {
    const logs = [paymentLog({ memo }), transferLog()];
    expect(checkPayment({ status: "success", logs }, 1_000 + GRACE_SECONDS, terms)).toEqual({ ok: true });
    expect(checkPayment({ status: "success", logs }, 1_001 + GRACE_SECONDS, terms)).toEqual({
      ok: false,
      check: "paid_too_late",
    });
  });
});
