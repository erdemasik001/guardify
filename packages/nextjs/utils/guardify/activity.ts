import { AGENT, FEE_RECIPIENTS, USDC, USDC_DECIMALS, labelOf, registryAbi, walletAbi } from "./config";
import {
  type Address,
  type Hex,
  decodeErrorResult,
  decodeEventLog,
  decodeFunctionData,
  formatUnits,
  hexToString,
  isAddressEqual,
} from "viem";

/** A log as the explorers and the RPC return it, normalised. */
export type RawLog = {
  address: Address;
  topics: Hex[];
  data: Hex;
  blockNumber: bigint;
  logIndex: number;
  txHash: Hex;
  timestamp: number;
};

/** A transaction to the wallet that reverted, with the revert data from replaying it. */
export type FailedTx = {
  hash: Hex;
  from: Address;
  input: Hex;
  blockNumber: bigint;
  timestamp: number;
  revertData?: Hex;
};

export type Tone = "ok" | "wait" | "blocked" | "fee" | "info";

export type Row = {
  id: string;
  tx: Hex;
  block: string;
  time: number;
  tone: Tone;
  title: string;
  detail: string;
};

export type Verdict = "FullMatch" | "PartialMatch" | "Mismatch" | "Flagged" | "None";

export type ContractVerdicts = {
  subject: Address;
  label?: string;
  codeHash: Hex;
  verdicts: { verifier: Address; verdict: Verdict; block: string; tx: Hex }[];
};

export type QueuedPayment = { id: string; to: Address; amount: string; memo: string; tx: Hex };

const VERDICTS: Verdict[] = ["None", "FullMatch", "PartialMatch", "Mismatch", "Flagged"];
export const REASONS = ["None", "ManualAllow", "Verified", "NoCode", "Flagged", "DelegatingCode", "BelowQuorum"];
const PAY_KINDS = ["Auto", "Approved", "Call"];

type Decoded = { name: string; args: Record<string, unknown>; log: RawLog };

export function decodeLogs(logs: RawLog[]): Decoded[] {
  const out: Decoded[] = [];
  for (const log of logs) {
    for (const abi of [walletAbi, registryAbi]) {
      try {
        const d = decodeEventLog({ abi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
        out.push({ name: String(d.eventName), args: (d.args ?? {}) as Record<string, unknown>, log });
        break;
      } catch {
        // not an event of this ABI
      }
    }
  }
  return out;
}

export function usdc(amount: bigint): string {
  return formatUnits(amount, USDC_DECIMALS);
}

export function shortAddress(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

export function nameOf(a: string): string {
  return labelOf(a) ?? shortAddress(a);
}

/** Memos are short ASCII strings right-padded with zeros (invoice and request ids), or a hash. */
export function memoText(memo: Hex): string {
  if (/^0x0*$/.test(memo)) return "";
  const text = hexToString(memo, { size: 32 }).replace(/\0+$/, "");
  return /^[\x20-\x7e]+$/.test(text) ? text : `${memo.slice(0, 10)}…`;
}

function tokenAmount(token: Address, amount: bigint): string {
  return isAddressEqual(token, USDC) ? `${usdc(amount)} USDC` : `${amount} units of ${shortAddress(token)}`;
}

/** Plain-language reason for a decoded wallet error. */
export function explainError(name: string, args: readonly unknown[]): string {
  const a = (i: number) => args[i] as never;
  switch (name) {
    case "TargetNotAllowed": {
      const reason = REASONS[Number(a(1))] ?? String(a(1));
      const why: Record<string, string> = {
        BelowQuorum: "not verified by enough verifiers",
        NoCode: "no contract code at that address",
        Flagged: "flagged by a verifier",
        DelegatingCode: "delegating code (proxy) is not allowed",
      };
      return `${nameOf(a(0))} blocked: ${why[reason] ?? reason} (${reason})`;
    }
    case "NotAgent":
      return isAddressEqual(a(0), AGENT)
        ? "the agent's access was revoked (NotAgent)"
        : `caller ${nameOf(a(0))} is not the agent (NotAgent)`;
    case "AgentExpired":
      return "the agent's access has expired (AgentExpired)";
    case "CapExceeded":
      return `daily cap reached: ${usdc(a(1))} spent + ${usdc(a(2))} > ${usdc(a(3))} USDC (CapExceeded)`;
    case "AboveThreshold":
      return `above the ${usdc(a(2))} USDC approval threshold (AboveThreshold)`;
    case "PayeeNotAllowed":
      return `${nameOf(a(0))} is not an allowed payee (PayeeNotAllowed)`;
    case "ForbiddenSelector":
      return `forbidden call ${String(a(0))} (ForbiddenSelector)`;
    case "ForbiddenTarget":
      return `${nameOf(a(0))} cannot be called (ForbiddenTarget)`;
    case "TokenNotConfigured":
      return `token ${nameOf(a(0))} has no policy (TokenNotConfigured)`;
    case "EnforcedPause":
      return "the wallet is paused (EnforcedPause)";
    case "OwnableUnauthorizedAccount":
      return `${nameOf(a(0))} is not the owner`;
    default:
      return name;
  }
}

export function decodeRevert(data: Hex | undefined): { name: string; args: readonly unknown[] } {
  if (!data || data === "0x") return { name: "reverted without a reason", args: [] };
  try {
    const d = decodeErrorResult({ abi: walletAbi, data });
    return { name: d.errorName, args: d.args ?? [] };
  } catch {
    return { name: `unknown error ${data.slice(0, 10)}`, args: [] };
  }
}

/** What a failed transaction tried to do, from its calldata. */
export function describeCall(input: Hex): string {
  try {
    const { functionName, args = [] } = decodeFunctionData({ abi: walletAbi, data: input });
    const a = args as readonly unknown[];
    if (functionName === "pay")
      return `pay ${tokenAmount(a[0] as Address, a[2] as bigint)} → ${nameOf(a[1] as string)}`;
    if (functionName === "executeWithToken")
      return `deposit ${tokenAmount(a[1] as Address, a[2] as bigint)} into ${nameOf(a[0] as string)}`;
    if (functionName === "execute") return `call ${nameOf(a[0] as string)}`;
    return functionName;
  } catch {
    return `call ${input.slice(0, 10)}`;
  }
}

function at(log: RawLog) {
  return { tx: log.txHash, block: log.blockNumber.toString(), time: log.timestamp };
}

/**
 * Builds the activity feed, newest first. A contract call and its payment (same tx) become one row, and so do an
 * approval and the payment it releases.
 */
export function buildRows(events: Decoded[], failed: FailedTx[]): Row[] {
  const rows: Row[] = [];
  const callByTx = new Map(events.filter(e => e.name === "CallExecuted").map(e => [e.log.txHash, e]));

  for (const e of events) {
    const id = `${e.log.txHash}:${e.log.logIndex}`;
    const g = e.args;
    switch (e.name) {
      case "PaymentExecuted": {
        const kind = PAY_KINDS[Number(g.kind)];
        const to = g.to as Address;
        const amount = tokenAmount(g.token as Address, g.amount as bigint);
        const memo = memoText(g.memo as Hex);
        if (kind === "Call") {
          const call = callByTx.get(e.log.txHash);
          const target = (call?.args.target as Address | undefined) ?? to;
          rows.push({
            id,
            ...at(e.log),
            tone: "ok",
            title: `${amount} → ${nameOf(target)}`,
            detail: `contract call, code verified${memo ? ` · memo ${memo}` : ""}`,
          });
        } else if (kind === "Approved") {
          rows.push({
            id,
            ...at(e.log),
            tone: "ok",
            title: `${amount} → ${nameOf(to)}`,
            detail: `approved by the owner (#${g.pendingId})${memo ? ` · memo ${memo}` : ""} · not counted against the cap`,
          });
        } else if (FEE_RECIPIENTS.some(f => isAddressEqual(f, to))) {
          rows.push({
            id,
            ...at(e.log),
            tone: "fee",
            title: `${amount} verification fee`,
            detail: "paid to a verifier",
          });
        } else {
          rows.push({
            id,
            ...at(e.log),
            tone: "ok",
            title: `${amount} → ${nameOf(to)}`,
            detail: `paid automatically${memo ? ` · memo ${memo}` : ""}`,
          });
        }
        break;
      }
      case "PaymentQueued":
        rows.push({
          id,
          ...at(e.log),
          tone: "wait",
          title: `${tokenAmount(g.token as Address, g.amount as bigint)} → ${nameOf(g.to as string)}`,
          detail: `queued for owner approval (#${g.pendingId})${memoText(g.memo as Hex) ? ` · memo ${memoText(g.memo as Hex)}` : ""}`,
        });
        break;
      case "PaymentRejected":
        rows.push({
          id,
          ...at(e.log),
          tone: "info",
          title: `Payment #${g.pendingId} rejected`,
          detail: "by the owner",
        });
        break;
      case "AgentRevoked":
        rows.push({
          id,
          ...at(e.log),
          tone: "blocked",
          title: "Agent revoked",
          detail: `by the owner · ${nameOf(g.agent as string)}`,
        });
        break;
      case "AgentSet":
        rows.push({
          id,
          ...at(e.log),
          tone: "info",
          title: "Agent set",
          detail: `${nameOf(g.agent as string)} until ${new Date(Number(g.expiry) * 1000).toISOString().slice(0, 10)}`,
        });
        break;
      case "TokenPolicySet":
        rows.push({
          id,
          ...at(e.log),
          tone: "info",
          title: "Spending policy changed",
          detail: `cap ${usdc(g.dailyCap as bigint)} USDC/day · approval above ${usdc(g.approvalThreshold as bigint)} USDC`,
        });
        break;
      case "OwnershipTransferred":
        rows.push({
          id,
          ...at(e.log),
          tone: "info",
          title: /^0x0+$/.test(g.previousOwner as string) ? "Wallet created" : "Owner changed",
          detail: /^0x0+$/.test(g.previousOwner as string)
            ? `owner ${shortAddress(g.newOwner as string)}`
            : `${nameOf(g.previousOwner as string)} → ${nameOf(g.newOwner as string)}`,
        });
        break;
      case "Paused":
      case "Unpaused":
        rows.push({ id, ...at(e.log), tone: "info", title: `Wallet ${e.name.toLowerCase()}`, detail: "by the owner" });
        break;
    }
  }

  for (const f of failed) {
    const err = decodeRevert(f.revertData);
    rows.push({
      id: f.hash,
      tx: f.hash,
      block: f.blockNumber.toString(),
      time: f.timestamp,
      tone: "blocked",
      title: `Blocked: ${describeCall(f.input)}`,
      detail: `${explainError(err.name, err.args)} · sent by ${nameOf(f.from)}`,
    });
  }

  rows.sort((x, y) => Number(BigInt(y.block) - BigInt(x.block)) || y.id.localeCompare(x.id));
  return groupFees(rows);
}

/** Verification fees come in bursts (one per verifier): show each burst as one row. */
function groupFees(rows: Row[]): Row[] {
  const out: Row[] = [];
  let burst: { amounts: number[]; at: number } | undefined;
  for (const row of rows) {
    if (row.tone !== "fee") {
      burst = undefined;
      out.push(row);
      continue;
    }
    const amount = parseFloat(row.title);
    if (!burst) {
      burst = { amounts: [amount], at: out.length };
      out.push(row);
      continue;
    }
    burst.amounts.push(amount);
    const total = burst.amounts.reduce((a, b) => a + b, 0);
    out[burst.at] = {
      ...out[burst.at],
      title: `${+total.toFixed(6)} USDC in verification fees`,
      detail: `${burst.amounts.length} payments to verifiers`,
    };
  }
  return out;
}

/** Latest verdict per (contract, verifier) from the registry's `Attested` events. */
export function buildContracts(events: Decoded[]): ContractVerdicts[] {
  const bySubject = new Map<string, ContractVerdicts>();
  for (const e of events) {
    if (e.name !== "Attested") continue;
    const subject = e.args.subject as Address;
    const key = subject.toLowerCase();
    const entry = bySubject.get(key) ?? {
      subject,
      label: labelOf(subject),
      codeHash: e.args.codeHash as Hex,
      verdicts: [],
    };
    const verifier = e.args.verifier as Address;
    const v = {
      verifier,
      verdict: VERDICTS[Number(e.args.verdict)] ?? "None",
      block: e.log.blockNumber.toString(),
      tx: e.log.txHash,
    };
    const i = entry.verdicts.findIndex(x => isAddressEqual(x.verifier, verifier));
    if (i < 0) entry.verdicts.push(v);
    else if (BigInt(v.block) >= BigInt(entry.verdicts[i].block)) entry.verdicts[i] = v;
    entry.codeHash = e.args.codeHash as Hex;
    bySubject.set(key, entry);
  }
  return [...bySubject.values()].sort((a, b) => maxBlock(b) - maxBlock(a));
}

function maxBlock(c: ContractVerdicts): number {
  return Math.max(...c.verdicts.map(v => Number(v.block)));
}

/** Contracts the wallet was asked to call, including blocked attempts, so they show even without any attestation. */
export function calledTargets(events: Decoded[], failed: FailedTx[]): Address[] {
  const out = new Map<string, Address>();
  for (const e of events)
    if (e.name === "CallExecuted") out.set((e.args.target as string).toLowerCase(), e.args.target as Address);
  for (const f of failed) {
    try {
      const { functionName, args = [] } = decodeFunctionData({ abi: walletAbi, data: f.input });
      const a = args as readonly unknown[];
      if (functionName === "executeWithToken" || functionName === "execute")
        out.set((a[0] as string).toLowerCase(), a[0] as Address);
      else if (functionName === "pay" && decodeRevert(f.revertData).name === "TargetNotAllowed")
        out.set((a[1] as string).toLowerCase(), a[1] as Address);
    } catch {
      // not a wallet call
    }
  }
  return [...out.values()];
}

/** Every queued payment, oldest first. The page reads each one's current status from the chain. */
export function queuedPayments(events: Decoded[]): QueuedPayment[] {
  return events
    .filter(e => e.name === "PaymentQueued")
    .map(e => ({
      id: String(e.args.pendingId),
      to: e.args.to as Address,
      amount: usdc(e.args.amount as bigint),
      memo: memoText(e.args.memo as Hex),
      tx: e.log.txHash,
    }));
}

/** The agent and expiry from the most recent `AgentSet`, for the "Restore agent" button. */
export function lastAgentSet(events: Decoded[]): { agent: Address; expiry: string } | undefined {
  const sets = events.filter(e => e.name === "AgentSet");
  const last = sets[sets.length - 1];
  return last ? { agent: last.args.agent as Address, expiry: String(last.args.expiry) } : undefined;
}
