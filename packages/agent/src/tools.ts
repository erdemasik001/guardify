import { encodeFunctionData, keccak256, type Hex } from "viem";
import { escrowAbi, PAY_KINDS, REASONS, registryAbi, VERDICTS, walletAbi } from "./abi.js";
import { blockWindows, type AgentChain, type DecodedError, type SendResult } from "./chain.js";
import type { AgentConfig } from "./config.js";
import { loadInvoices, type Invoice } from "./invoices.js";
import { checkAddress, formatUsdc, InputError, memoOf, parseUsdc } from "./units.js";
import { advertisedSource, verifyEverywhere } from "./verify-client.js";

/** What the terminal shows. One call per step (docs/agent-spec.md §5). */
export interface Reporter {
  step(kind: "read" | "ok" | "fail" | "queued" | "fee", label: string, detail: string, tx?: Hex): void;
}

export interface LogEntry {
  time: string;
  kind: string;
  invoiceId?: string;
  to: Hex;
  amount: string;
  status: "executed" | "queued" | "reverted";
  reason?: string;
  tx: Hex;
  block: string;
}

export interface ToolContext {
  config: AgentConfig;
  chain: AgentChain;
  report: Reporter;
  /** invoices to work on in this run (ids); undefined = every file */
  invoiceIds?: string[];
  /** block the run started at; get_log reads wallet events from a little before it */
  startBlock: bigint;
  /** transactions this run sent, including reverted ones (D7) */
  sent: LogEntry[];
  /** outcome per invoice in this run */
  outcomes: Map<string, "executed" | "queued" | "reverted">;
  /** verdicts returned by request_verification in this run, by lower-case address */
  verdicts?: Map<string, { verifier: string; verdict?: string }[]>;
}

/** A tool failure the model should see as `is_error` (never a thrown crash). */
export class ToolFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
  toJSON() {
    return { error: this.code, message: this.message, ...this.details };
  }
}

const USDC = "USDC";
const errorText = (e?: DecodedError) =>
  e ? `${e.name}(${e.args.map(a => (typeof a === "bigint" ? a.toString() : String(a))).join(", ")})` : "reverted";
/** Error args with Reason enums named, for the model and the log. */
function describe(e?: DecodedError): string {
  if (!e) return "reverted";
  if (e.name === "TargetNotAllowed") return `TargetNotAllowed(${e.args[0]}, ${REASONS[Number(e.args[1])] ?? e.args[1]})`;
  return errorText(e);
}

function wrapInput<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof InputError) throw new ToolFailure(e.code, e.message);
    throw e;
  }
}

export function makeTools(ctx: ToolContext) {
  const { config, chain, report } = ctx;
  const a = config.addresses;
  const invoices = (): Invoice[] => loadInvoices(config.invoicesDir, a, ctx.invoiceIds);
  const findInvoice = (id: string) => {
    const inv = invoices().find(i => i.id === id);
    if (!inv) throw new ToolFailure("unknown_invoice", `no invoice ${id} in this run`);
    return inv;
  };

  function record(r: SendResult, kind: string, to: Hex, amount: bigint, invoiceId?: string, pendingId?: bigint) {
    const status = r.status === "reverted" ? "reverted" : pendingId ? "queued" : "executed";
    const entry: LogEntry = {
      time: new Date().toISOString(),
      kind,
      invoiceId,
      to,
      amount: formatUsdc(amount),
      status,
      reason: r.status === "reverted" ? describe(r.error) : undefined,
      tx: r.tx,
      block: r.blockNumber.toString(),
    };
    ctx.sent.push(entry);
    if (invoiceId) ctx.outcomes.set(invoiceId, status);
    return entry;
  }

  /** PaymentQueued id from a receipt, if the payment was queued. */
  function queuedId(r: SendResult): bigint | undefined {
    const topic = keccak256(new TextEncoder().encode("PaymentQueued(uint256,address,address,uint256,bytes32)"));
    const log = r.logs.find(l => l.address.toLowerCase() === a.wallet.toLowerCase() && l.topics[0] === topic);
    return log?.topics[1] ? BigInt(log.topics[1]) : undefined;
  }

  return {
    async read_invoices(input: { status: "unpaid" | "all" }) {
      const all = invoices();
      const list = input.status === "all" ? all : all.filter(i => !ctx.outcomes.has(i.id) || ctx.outcomes.get(i.id) === "reverted");
      report.step("read", "read_invoices", `${list.length} ${input.status}`);
      return {
        invoices: list.map(i => ({ ...i, outcomeThisRun: ctx.outcomes.get(i.id) ?? null })),
      };
    },

    async get_policy(_input: { token: "USDC" }) {
      const read = <T>(functionName: string, args: unknown[] = []) =>
        chain.pub.readContract({ address: a.wallet, abi: walletAbi, functionName: functionName as never, args: args as never }) as Promise<T>;
      const [policy, spent, verifiers, quorum, expiry, paused, agent, block] = await Promise.all([
        read<[boolean, bigint, bigint]>("tokenPolicy", [a.usdc]),
        read<bigint>("spentInWindow", [a.usdc]),
        read<Hex[]>("verifiers"),
        read<number>("quorum"),
        read<bigint>("agentExpiry"),
        read<boolean>("paused"),
        read<Hex>("agent"),
        chain.pub.getBlock(),
      ]);
      const now = Number(block.timestamp);
      const out = {
        token: USDC,
        dailyCap: formatUsdc(policy[1]),
        spentInWindow: formatUsdc(spent),
        approvalThreshold: formatUsdc(policy[2]),
        verifiers,
        quorum,
        agentExpiry: new Date(Number(expiry) * 1000).toISOString(),
        chainTime: new Date(now * 1000).toISOString(),
        agentActive: agent.toLowerCase() === chain.account.address.toLowerCase() && Number(expiry) > now,
        paused,
        note: "spentInWindow counts automatic payments, contract calls and verification fees over the last 24 hours. Payments the owner approves do not count against the cap.",
      };
      report.step("read", "get_policy", `spent ${out.spentInWindow} / ${out.dailyCap} · threshold ${out.approvalThreshold}`);
      return out;
    },

    async check_contract(input: { address: string }) {
      const address = wrapInput(() => checkAddress(input.address));
      const code = await chain.pub.getCode({ address });
      const hasCode = !!code && code !== "0x";
      const codeHash = hasCode ? keccak256(code!) : null;
      const [ok, reason] = (await chain.pub.readContract({
        address: a.wallet,
        abi: walletAbi,
        functionName: "isAllowed",
        args: [address],
      })) as [boolean, number];
      const verifiers = (await chain.pub.readContract({ address: a.wallet, abi: walletAbi, functionName: "verifiers" })) as Hex[];
      const records = codeHash
        ? await Promise.all(
            verifiers.map(async v => {
              const m = await chain.pub.readContract({
                address: a.registry,
                abi: registryAbi,
                functionName: "matchOf",
                args: [codeHash, v],
              });
              return { verifier: v, verdict: VERDICTS[m.verdict], flags: m.flags, sourceHash: m.verdict ? m.sourceHash : null };
            }),
          )
        : [];
      const matches = records.filter(r => r.verdict === "FullMatch" || r.verdict === "PartialMatch").length;
      report.step("read", "check_contract", `${input.address.slice(0, 10)}…  ${REASONS[reason]} (${matches}/${verifiers.length})`);
      const verifiedThisRun = ctx.verdicts?.get(address.toLowerCase()) ?? null;
      return {
        address,
        hasCode,
        codeHash,
        allowed: ok,
        reason: REASONS[reason],
        matches,
        records,
        verificationThisRun: verifiedThisRun,
        note: "records lists stored matches only. A Mismatch is published as an event and never stored, so a contract that failed verification still shows no records and stays BelowQuorum.",
      };
    },

    async request_verification(input: { address: string }) {
      const address = wrapInput(() => checkAddress(input.address));
      const bundle = advertisedSource(config.sourcesDir, address);
      if (!bundle) throw new ToolFailure("no_published_source", `no published source is advertised for ${address}`);
      const results = await verifyEverywhere({
        chain,
        wallet: a.wallet,
        urls: config.verifierUrls,
        address,
        bundle,
        onPayment: (url, amount, r) => {
          const entry = record(r as SendResult, "verification_fee", a.owner, amount);
          report.step(r.status === "success" ? "fee" : "fail", "verification fee", `${formatUsdc(amount)} USDC → ${new URL(url).port}${entry.reason ? "  " + entry.reason : ""}`, r.tx);
        },
      });
      ctx.verdicts ??= new Map();
      ctx.verdicts.set(address.toLowerCase(), results.map(r => ({ verifier: r.verifier, verdict: r.verdict })));
      const total = results.reduce((s, r) => s + BigInt(r.feePaid), 0n);
      const verdicts = results.map(r => r.verdict ?? "error");
      report.step("fee", "request_verification", `${formatUsdc(total)} USDC fees → ${verdicts.join(", ")}`);
      return {
        results: results.map(r => ({ ...r, feePaid: formatUsdc(BigInt(r.feePaid)) })),
        totalFees: formatUsdc(total),
      };
    },

    async pay(input: { invoiceId: string; to: string; amount: string; token: "USDC"; reference: string }) {
      const { to, amount, memo } = wrapInput(() => ({
        to: checkAddress(input.to, "to"),
        amount: parseUsdc(input.amount),
        memo: memoOf(input.reference),
      }));
      findInvoice(input.invoiceId);
      const r = await chain.send(a.wallet, encodeFunctionData({ abi: walletAbi, functionName: "pay", args: [a.usdc, to, amount, memo] }));
      const pendingId = r.status === "success" ? queuedId(r) : undefined;
      const entry = record(r, "pay", to, amount, input.invoiceId, pendingId);
      if (entry.status === "reverted") {
        report.step("fail", `pay ${input.invoiceId}`, `${entry.reason}`, r.tx);
        return { status: "reverted", tx: r.tx, error: r.error?.name, reason: entry.reason };
      }
      if (pendingId) {
        report.step("queued", `pay ${input.invoiceId}`, `${input.amount} USDC queued #${pendingId} (owner approval)`, r.tx);
        return { status: "queued", tx: r.tx, pendingId: pendingId.toString() };
      }
      report.step("ok", `pay ${input.invoiceId}`, `${input.amount} USDC → ${to.slice(0, 8)}…`, r.tx);
      return { status: "executed", tx: r.tx };
    },

    async escrow_deposit(input: { invoiceId: string; escrow: string; payee: string; amount: string; token: "USDC" }) {
      const inv = findInvoice(input.invoiceId);
      const { escrow, payee, amount } = wrapInput(() => ({
        escrow: checkAddress(input.escrow, "escrow"),
        payee: checkAddress(input.payee, "payee"),
        amount: parseUsdc(input.amount),
      }));
      const invoiceKey = memoOf(inv.payment.reference);
      const data = encodeFunctionData({ abi: escrowAbi, functionName: "deposit", args: [invoiceKey, payee, amount] });
      const r = await chain.send(
        a.wallet,
        encodeFunctionData({ abi: walletAbi, functionName: "executeWithToken", args: [escrow, a.usdc, amount, data] }),
      );
      const entry = record(r, "escrow_deposit", escrow, amount, input.invoiceId);
      if (entry.status === "reverted") {
        report.step("fail", `escrow_deposit ${input.invoiceId}`, `${entry.reason}`, r.tx);
        return { status: "reverted", tx: r.tx, error: r.error?.name, reason: entry.reason };
      }
      const allowance = await chain.pub.readContract({
        address: a.usdc,
        abi: [{ type: "function", name: "allowance", stateMutability: "view", inputs: [{ type: "address" }, { type: "address" }], outputs: [{ type: "uint256" }] }],
        functionName: "allowance",
        args: [a.wallet, escrow],
      });
      report.step("ok", `escrow_deposit ${input.invoiceId}`, `${input.amount} USDC → ${escrow.slice(0, 8)}…  allowance after tx: ${allowance}`, r.tx);
      return { status: "executed", tx: r.tx, allowanceAfter: allowance.toString() };
    },

    async get_log(input: { limit: number }) {
      const limit = Math.max(1, Math.min(50, Math.floor(input.limit) || 20));
      const fromBlock = ctx.startBlock > 1800n ? ctx.startBlock - 1800n : 0n;
      const head = await chain.pub.getBlockNumber();
      const events = (
        await Promise.all(
          blockWindows(fromBlock, head).map(([from, to]) =>
            chain.pub.getContractEvents({ address: a.wallet, abi: walletAbi, fromBlock: from, toBlock: to }),
          ),
        )
      ).flat();
      const onChain = events
        .filter(e => ["PaymentExecuted", "PaymentQueued", "PaymentApproved", "PaymentRejected", "AgentRevoked"].includes(e.eventName))
        .map(e => {
          const args = (e as unknown as { args: Record<string, unknown> }).args;
          return {
            block: e.blockNumber.toString(),
            kind: e.eventName === "PaymentExecuted" ? `paid (${PAY_KINDS[Number(args.kind)]})` : e.eventName,
            to: (args.to as string) ?? null,
            amount: typeof args.amount === "bigint" ? formatUsdc(args.amount) : null,
            pendingId: args.pendingId !== undefined ? String(args.pendingId) : null,
            status: e.eventName === "PaymentQueued" ? "queued" : "executed",
            tx: e.transactionHash,
          };
        });
      const failed = ctx.sent.filter(s => s.status === "reverted").map(s => ({ ...s, kind: `${s.kind} (reverted)` }));
      const entries = [...onChain, ...failed].sort((x, y) => Number(BigInt(y.block) - BigInt(x.block))).slice(0, limit);
      report.step("read", "get_log", `${entries.length} entries`);
      return { entries };
    },
  };
}

export type Tools = ReturnType<typeof makeTools>;
