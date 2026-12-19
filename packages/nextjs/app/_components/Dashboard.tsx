"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { type Address, type Hex, erc20Abi, isAddressEqual, parseUnits } from "viem";
import { useAccount, useReadContracts, useWriteContract } from "wagmi";
import { RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";
import { useTargetNetwork, useTransactor } from "~~/hooks/scaffold-eth";
import type { ContractVerdicts, QueuedPayment, Row, Tone } from "~~/utils/guardify/activity";
import { nameOf, shortAddress, usdc } from "~~/utils/guardify/activity";
import { AGENT, DEFAULT_AGENT_EXPIRY, USDC, USDC_DECIMALS, WALLET, walletAbi } from "~~/utils/guardify/config";

type Activity = {
  view: "reset" | "all";
  since: string;
  source: string;
  head: string;
  forkBlock: string | null;
  fork: boolean;
  rows: Row[];
  contracts: (ContractVerdicts & { allowed: boolean; reason: string })[];
  queued: QueuedPayment[];
  lastAgentSet: { agent: Address; expiry: string } | null;
  error?: string;
};

const POLL_MS = 3_000;
const OPEN = 1; // PendingStatus.Open

/** Day and time: the history spans several days. */
const formatTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

const toneStyle: Record<Tone, { dot: string; row: string; mark: string }> = {
  ok: { dot: "bg-success", row: "", mark: "✓" },
  wait: { dot: "bg-warning", row: "bg-warning/10", mark: "⏸" },
  blocked: { dot: "bg-error", row: "bg-error/10", mark: "⛔" },
  fee: { dot: "bg-base-300", row: "opacity-70", mark: "$" },
  info: { dot: "bg-base-300", row: "opacity-80", mark: "i" },
};

export function Dashboard() {
  const { address } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const chainId = targetNetwork.id;
  const [view, setView] = useState<"reset" | "all">("reset");
  const { writeContractAsync } = useWriteContract();
  const transactor = useTransactor();
  const [busy, setBusy] = useState<string>();

  const wallet = { address: WALLET, abi: walletAbi, chainId } as const;
  const state = useReadContracts({
    contracts: [
      { ...wallet, functionName: "owner" },
      { ...wallet, functionName: "agent" },
      { ...wallet, functionName: "agentExpiry" },
      { ...wallet, functionName: "paused" },
      { ...wallet, functionName: "tokenPolicy", args: [USDC] },
      { ...wallet, functionName: "spentInWindow", args: [USDC] },
      { address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [WALLET], chainId },
      { ...wallet, functionName: "quorum" },
      { ...wallet, functionName: "verifiers" },
    ],
    query: { refetchInterval: POLL_MS },
  });
  const [owner, agent, expiry, paused, policy, spent, balance, quorum, verifiers] = (state.data ?? []).map(
    r => r.result,
  ) as [
    Address | undefined,
    Address | undefined,
    bigint | undefined,
    boolean | undefined,
    readonly [boolean, bigint, bigint] | undefined,
    bigint | undefined,
    bigint | undefined,
    number | undefined,
    readonly Address[] | undefined,
  ];
  const verifierName = (v: Address) => {
    const i = verifiers?.findIndex(x => isAddressEqual(x, v)) ?? -1;
    return i >= 0 ? `verifier ${i + 1}` : shortAddress(v);
  };

  const activity = useQuery<Activity>({
    queryKey: ["guardify-activity", view],
    queryFn: async () => {
      const res = await fetch(`/api/activity?view=${view}`, { cache: "no-store" });
      const body = (await res.json()) as Activity;
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      return body;
    },
    refetchInterval: POLL_MS,
  });
  const data = activity.data;

  const queued = data?.queued ?? [];
  const pendingReads = useReadContracts({
    contracts: queued.map(q => ({ ...wallet, functionName: "pending", args: [BigInt(q.id)] }) as const),
    query: { refetchInterval: POLL_MS, enabled: queued.length > 0 },
  });
  const open = queued.filter((q, i) => {
    const p = pendingReads.data?.[i]?.result as { status: number } | undefined;
    return p && Number(p.status) === OPEN;
  });

  // approving more than the wallet holds would only revert
  const tooLarge = (q: QueuedPayment) => balance !== undefined && parseUnits(q.amount, USDC_DECIMALS) > balance;

  const isOwner = !!address && !!owner && isAddressEqual(address, owner);
  // eslint-disable-next-line react-hooks/purity -- the expiry check needs the current time on every render
  const now = BigInt(Math.floor(Date.now() / 1000));
  const agentActive = !!agent && agent !== "0x0000000000000000000000000000000000000000" && (expiry ?? 0n) > now;

  const send = async (key: string, functionName: string, args: readonly unknown[] = []) => {
    setBusy(key);
    try {
      await transactor(() => writeContractAsync({ ...wallet, functionName, args } as never));
      await Promise.all([state.refetch(), activity.refetch(), pendingReads.refetch()]);
    } finally {
      setBusy(undefined);
    }
  };

  const restoreAgent = data?.lastAgentSet?.agent ?? AGENT;
  const restoreExpiry =
    data?.lastAgentSet && BigInt(data.lastAgentSet.expiry) > now
      ? BigInt(data.lastAgentSet.expiry)
      : DEFAULT_AGENT_EXPIRY;

  const txLink = (row: { tx: Hex; block: string }) => {
    const explorer = "https://sepolia.basescan.org";
    if (data?.fork && data.forkBlock && BigInt(row.block) > BigInt(data.forkBlock)) return undefined;
    return `${explorer}/tx/${row.tx}`;
  };

  const cap = policy?.[1];
  const threshold = policy?.[2];
  const pct = cap && spent !== undefined ? Math.min(100, Number((spent * 10000n) / (cap === 0n ? 1n : cap)) / 100) : 0;

  return (
    <div className="w-full max-w-5xl mx-auto px-4 py-6 flex flex-col gap-4">
      {/* Intro */}
      <section className="px-1">
        <h1 className="text-2xl font-bold m-0">Limits control how much. Guardify also controls where.</h1>
        <p className="m-0 mt-1 opacity-80">
          An AI agent pays invoices from this smart contract wallet. The wallet enforces a daily cap, asks the owner
          about large payments, and refuses contracts whose code hasn&apos;t been verified.{" "}
          <a className="link" href="https://github.com/erdemasik001/guardify#readme" target="_blank" rel="noreferrer">
            How it works
          </a>
        </p>
      </section>

      {/* Agent */}
      <section className="card bg-base-100 shadow-sm">
        <div className="card-body py-4 flex-row flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2 text-lg">
              <span
                className={`inline-block shrink-0 w-3 h-3 rounded-full ${agentActive && !paused ? "bg-success" : "bg-error"}`}
              />
              <span className="font-semibold">Agent</span>
              {state.data ? (
                <>
                  <span className="font-mono">{agent && agentActive ? shortAddress(agent) : "none"}</span>
                  <span className="opacity-70">
                    {agentActive
                      ? `· active · expires ${new Date(Number(expiry) * 1000).toISOString().slice(0, 10)}`
                      : "· revoked"}
                    {paused ? " · wallet paused" : ""}
                  </span>
                </>
              ) : (
                <span className="loading loading-dots loading-sm" />
              )}
            </div>
            <div className="text-sm opacity-70">
              AgentWallet <span className="font-mono">{shortAddress(WALLET)}</span> · balance{" "}
              {balance !== undefined ? `${usdc(balance)} USDC` : "…"} · owner{" "}
              <span className="font-mono">{owner ? shortAddress(owner) : "…"}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            {!isOwner && <span className="text-sm opacity-70">Connect the owner wallet to act</span>}
            {!state.data ? null : agentActive ? (
              <button
                className="btn btn-error"
                disabled={!isOwner || !!busy}
                onClick={() => send("revoke", "revokeAgent")}
              >
                {busy === "revoke" ? <span className="loading loading-spinner loading-sm" /> : null}
                Revoke agent
              </button>
            ) : (
              <button
                className="btn btn-success"
                disabled={!isOwner || !!busy}
                onClick={() => send("restore", "setAgent", [restoreAgent, restoreExpiry])}
              >
                {busy === "restore" ? <span className="loading loading-spinner loading-sm" /> : null}
                Restore agent
              </button>
            )}
            <button
              className="btn btn-outline btn-sm"
              disabled={!isOwner || !!busy}
              onClick={() => send("pause", paused ? "unpause" : "pause")}
            >
              {paused ? "Unpause wallet" : "Pause wallet"}
            </button>
            {!address && <RainbowKitCustomConnectButton />}
          </div>
        </div>
      </section>

      {/* Cap */}
      <section className="card bg-base-100 shadow-sm">
        <div className="card-body py-4 gap-2">
          <div className="flex flex-wrap justify-between items-baseline gap-2">
            <div className="text-lg">
              <span className="font-semibold">Last 24 h:</span>{" "}
              <span className="font-mono text-xl">
                {spent !== undefined && cap !== undefined ? `${usdc(spent)} / ${usdc(cap)} USDC` : "…"}
              </span>
            </div>
            <div className="opacity-70">
              Owner approval above {threshold !== undefined ? `${usdc(threshold)} USDC` : "…"}
            </div>
          </div>
          <progress
            className={`progress w-full ${pct >= 100 ? "progress-error" : pct >= 75 ? "progress-warning" : "progress-success"}`}
            value={pct}
            max={100}
          />
          <div className="text-xs opacity-60">
            Counts automatic payments, contract calls and verification fees. Payments the owner approves don&apos;t
            count.
          </div>
        </div>
      </section>

      {/* Pending approvals */}
      <section className="card bg-base-100 shadow-sm">
        <div className="card-body py-4 gap-2">
          <h2 className="font-semibold text-lg m-0">Pending approvals</h2>
          {open.length === 0 ? (
            <div className="opacity-60 text-sm">Nothing waiting.</div>
          ) : (
            open.map(q => (
              <div
                key={q.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-warning/10 rounded-lg px-3 py-2"
              >
                <div>
                  <span className="font-mono">#{q.id}</span> <span className="font-semibold">{q.amount} USDC</span> →{" "}
                  {nameOf(q.to)} {q.memo && <span className="opacity-70">· invoice {q.memo}</span>}
                  {tooLarge(q) && (
                    <div className="text-xs opacity-80">
                      Can&apos;t be approved now: the wallet holds only {usdc(balance!)} USDC.
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <button
                    className="btn btn-success btn-sm"
                    disabled={!isOwner || !!busy || tooLarge(q)}
                    onClick={() => send(`approve-${q.id}`, "approve", [BigInt(q.id)])}
                  >
                    {busy === `approve-${q.id}` ? <span className="loading loading-spinner loading-xs" /> : null}
                    Approve
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={!isOwner || !!busy}
                    onClick={() => send(`reject-${q.id}`, "reject", [BigInt(q.id)])}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Activity */}
      <section className="card bg-base-100 shadow-sm">
        <div className="card-body py-4 gap-2">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 className="font-semibold text-lg m-0">Activity</h2>
            <div className="flex items-center gap-3 text-sm">
              <div role="tablist" className="tabs tabs-box tabs-sm">
                <button
                  role="tab"
                  className={`tab ${view === "reset" ? "tab-active" : ""}`}
                  onClick={() => setView("reset")}
                >
                  This demo run
                </button>
                <button
                  role="tab"
                  className={`tab ${view === "all" ? "tab-active" : ""}`}
                  onClick={() => setView("all")}
                >
                  All history
                </button>
              </div>
            </div>
          </div>
          {activity.error && (
            <div className="alert alert-error text-sm py-2">
              Could not load activity: {String(activity.error.message)}
            </div>
          )}
          {!data && !activity.error && <span className="loading loading-dots loading-md" />}
          {data && data.rows.length === 0 && <div className="opacity-60 text-sm">No activity yet.</div>}
          <ul className="flex flex-col gap-1">
            {data?.rows.map(row => {
              const s = toneStyle[row.tone];
              const link = txLink(row);
              return (
                <li key={row.id} className={`flex items-center gap-3 rounded-lg px-3 py-2 ${s.row}`}>
                  <span className={`shrink-0 w-6 h-6 rounded-full ${s.dot} text-xs flex items-center justify-center`}>
                    {s.mark}
                  </span>
                  <div className="grow min-w-0">
                    <div className={`font-medium ${row.tone === "blocked" ? "text-error" : ""}`}>{row.title}</div>
                    <div className="text-xs opacity-70 truncate">{row.detail}</div>
                  </div>
                  <div className="text-xs opacity-60 shrink-0 text-right">
                    {row.time ? formatTime(row.time) : ""}
                    <br />
                    {link ? (
                      <a className="link" href={link} target="_blank" rel="noreferrer">
                        basescan ↗
                      </a>
                    ) : (
                      <span className="font-mono">{row.tx.slice(0, 10)}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* Contracts */}
      <section className="card bg-base-100 shadow-sm">
        <div className="card-body py-4 gap-2">
          <h2 className="font-semibold text-lg m-0">Contracts and verdicts</h2>
          {data && data.contracts.length === 0 && <div className="opacity-60 text-sm">No contracts checked yet.</div>}
          {data?.contracts.map(c => {
            const matches = c.verdicts.filter(v => v.verdict === "FullMatch" || v.verdict === "PartialMatch").length;
            return (
              <div
                key={c.subject}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 bg-base-200"
              >
                <div>
                  <span className="font-semibold">{c.label ?? shortAddress(c.subject)}</span>{" "}
                  <span className="font-mono text-xs opacity-60">{shortAddress(c.subject)}</span>
                  <div className="text-xs opacity-80 flex flex-wrap gap-1 mt-1">
                    {c.verdicts.length === 0 && <span>no verifier results</span>}
                    {c.verdicts.map(v => (
                      <span
                        key={v.verifier}
                        className={`badge badge-sm ${v.verdict === "FullMatch" || v.verdict === "PartialMatch" ? "badge-success" : "badge-error"}`}
                        title={v.verifier}
                      >
                        {verifierName(v.verifier)}: {v.verdict}
                      </span>
                    ))}
                  </div>
                </div>
                <div className={`font-semibold ${c.allowed ? "text-success" : "text-error"}`}>
                  {c.allowed ? "✓ allowed" : "⛔ blocked"} · {c.reason} · {matches} match
                  {quorum !== undefined ? ` (quorum ${quorum})` : ""}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="text-xs opacity-50 text-center">
        {data
          ? `data: ${data.source} · block ${data.head}${data.fork ? ` · local fork of Base Sepolia at ${data.forkBlock}` : ""}`
          : ""}
      </div>
    </div>
  );
}
