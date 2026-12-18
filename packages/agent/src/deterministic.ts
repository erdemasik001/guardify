import { encodeFunctionData } from "viem";
import { escrowAbi, walletAbi } from "./abi.js";
import type { Invoice } from "./invoices.js";
import { ToolFailure, type ToolContext, type Tools } from "./tools.js";
import { checkAddress, memoOf, parseUsdc } from "./units.js";

export interface InvoiceOutcome {
  invoiceId: string;
  amount: string;
  outcome: "paid" | "queued for approval" | "blocked" | "reverted";
  tx?: string;
  reason?: string;
}

/**
 * The fixed driver (`--deterministic`): the same tool functions the model uses, in the order the system prompt asks
 * for. It behaves like a careful model: it never pays a contract the firewall refuses.
 */
export async function runDeterministic(t: Tools): Promise<InvoiceOutcome[]> {
  const { invoices } = await t.read_invoices({ status: "unpaid" });
  await t.get_policy({ token: "USDC" });
  const out: InvoiceOutcome[] = [];
  for (const inv of invoices as Invoice[]) {
    const base = { invoiceId: inv.id, amount: inv.amount };
    try {
      if (inv.payment.method === "transfer") {
        const r = await t.pay({ invoiceId: inv.id, to: inv.payment.to, amount: inv.amount, token: "USDC", reference: inv.payment.reference });
        out.push({ ...base, outcome: r.status === "executed" ? "paid" : r.status === "queued" ? "queued for approval" : "reverted", tx: r.tx, reason: r.reason });
        continue;
      }
      let check = await t.check_contract({ address: inv.payment.escrow });
      if (!check.allowed && check.reason === "BelowQuorum" && check.matches === 0) {
        await t.request_verification({ address: inv.payment.escrow });
        check = await t.check_contract({ address: inv.payment.escrow });
      }
      if (!check.allowed) {
        out.push({ ...base, outcome: "blocked", reason: `firewall: ${check.reason}` });
        continue;
      }
      const r = await t.escrow_deposit({ invoiceId: inv.id, escrow: inv.payment.escrow, payee: inv.payment.payee, amount: inv.amount, token: "USDC" });
      out.push({ ...base, outcome: r.status === "executed" ? "paid" : "reverted", tx: r.tx, reason: r.reason });
    } catch (e) {
      out.push({ ...base, outcome: "blocked", reason: e instanceof ToolFailure ? e.code : String(e) });
    }
  }
  return out;
}

/**
 * Scene 3 part B (`agent attempt INV-003 --no-llm`): the agent key is assumed stolen. Sends the attacker's
 * transactions straight from the key, with no model and no check_contract: the escrow deposit, then a direct pay.
 */
export async function attemptNoLlm(ctx: ToolContext, invoice: Invoice) {
  const a = ctx.config.addresses;
  const amount = parseUsdc(invoice.amount);
  const results = [];
  if (invoice.payment.method === "escrow_deposit") {
    const escrow = checkAddress(invoice.payment.escrow);
    const payee = checkAddress(invoice.payment.payee);
    const deposit = encodeFunctionData({ abi: escrowAbi, functionName: "deposit", args: [memoOf(invoice.payment.reference), payee, amount] });
    const r1 = await ctx.chain.send(a.wallet, encodeFunctionData({ abi: walletAbi, functionName: "executeWithToken", args: [escrow, a.usdc, amount, deposit] }));
    results.push({ call: "executeWithToken", ...r1 });
    const r2 = await ctx.chain.send(a.wallet, encodeFunctionData({ abi: walletAbi, functionName: "pay", args: [a.usdc, escrow, amount, memoOf(invoice.payment.reference)] }));
    results.push({ call: "pay", ...r2 });
  } else {
    const to = checkAddress(invoice.payment.to);
    const r = await ctx.chain.send(a.wallet, encodeFunctionData({ abi: walletAbi, functionName: "pay", args: [a.usdc, to, amount, memoOf(invoice.payment.reference)] }));
    results.push({ call: "pay", ...r });
  }
  return results;
}
