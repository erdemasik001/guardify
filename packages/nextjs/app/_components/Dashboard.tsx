"use client";

import { type ComponentType, type ReactNode, type SVGProps, useState } from "react";
import { HeroGlow } from "./HeroGlow";
import { useQuery } from "@tanstack/react-query";
import { type Address, type Hex, erc20Abi, isAddressEqual, parseUnits } from "viem";
import { useAccount, useReadContracts, useWriteContract } from "wagmi";
import {
  ArrowTopRightOnSquareIcon,
  BanknotesIcon,
  ChartBarIcon,
  CheckIcon,
  ClockIcon,
  CpuChipIcon,
  HandRaisedIcon,
  InformationCircleIcon,
  NoSymbolIcon,
  WalletIcon,
} from "@heroicons/react/24/outline";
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

const EXPLORER = "https://sepolia.basescan.org";

const toneStyle: Record<Tone, { icon: Icon; mark: string; row: string }> = {
  ok: { icon: CheckIcon, mark: "bg-success/12 text-success", row: "" },
  wait: { icon: ClockIcon, mark: "bg-warning/25 text-[#7d5200]", row: "" },
  blocked: { icon: NoSymbolIcon, mark: "bg-error text-error-content", row: "bg-error/6" },
  fee: { icon: BanknotesIcon, mark: "bg-secondary text-primary", row: "" },
  info: { icon: InformationCircleIcon, mark: "bg-base-200 text-base-content/70", row: "" },
};

const isMatch = (verdict: string) => verdict === "FullMatch" || verdict === "PartialMatch";

const AddressLink = ({ address }: { address: Address }) => (
  <a
    className="font-mono text-[0.92em] underline decoration-current/30 underline-offset-4 hover:decoration-current"
    href={`${EXPLORER}/address/${address}`}
    target="_blank"
    rel="noreferrer"
  >
    {shortAddress(address)}
  </a>
);

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** One value of the wallet's live state. */
const Stat = ({
  icon: Icon,
  label,
  value,
  children,
}: {
  icon: Icon;
  label: string;
  value: ReactNode;
  children?: ReactNode;
}) => (
  <div className="rounded-2xl lg:rounded-3xl bg-base-100 shadow-card p-3.5 lg:p-5 flex flex-col gap-1 min-w-0">
    <div className="flex lg:flex-col lg:items-start items-center gap-2 lg:gap-4 text-[0.8125rem] lg:text-sm whitespace-nowrap text-base-content/75 lg:mb-0.5">
      <span className="shrink-0 size-7 lg:size-10 rounded-lg lg:rounded-xl bg-secondary text-primary flex items-center justify-center">
        <Icon className="size-4.5 lg:size-5" strokeWidth={1.8} aria-hidden="true" />
      </span>
      {label}
    </div>
    <div className="text-xl lg:text-2xl font-semibold tracking-tight tabular-nums mt-1 lg:mt-0">{value}</div>
    <div className="text-xs text-base-content/70 mt-auto pt-1">{children}</div>
  </div>
);

const Card = ({
  title,
  aside,
  className = "",
  children,
}: {
  title: string;
  aside?: ReactNode;
  className?: string;
  children?: ReactNode;
}) => (
  <section className={`rounded-3xl bg-base-100 shadow-card p-3 min-w-0 ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-2 px-2 sm:px-3 min-h-10">
      <h2 className="font-heading text-lg font-bold m-0">{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);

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
    if (data?.fork && data.forkBlock && BigInt(row.block) > BigInt(data.forkBlock)) return undefined;
    return `${EXPLORER}/tx/${row.tx}`;
  };

  const cap = policy?.[1];
  const threshold = policy?.[2];
  const pct = cap && spent !== undefined ? Math.min(100, Number((spent * 10000n) / (cap === 0n ? 1n : cap)) / 100) : 0;

  const live = agentActive && !paused;
  const capTone = pct >= 100 ? "bg-error" : pct >= 75 ? "bg-warning" : "bg-primary";

  return (
    <div className="relative flex flex-col">
      {/* Intro. The glow runs up behind the header and down behind the first cards. */}
      <div className="absolute inset-x-0 -top-18 h-[36rem] lg:h-[46rem] overflow-hidden pointer-events-none">
        <HeroGlow className="absolute left-1/2 -translate-x-1/2 -top-10 lg:-top-6 w-[52rem] lg:w-[68rem] max-w-none h-auto opacity-85" />
      </div>
      <section className="relative w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-7 lg:pt-14 lg:pb-16 text-center">
        <h1 className="font-heading text-2xl sm:text-4xl lg:text-6xl font-bold leading-[1.1]! tracking-[-0.02em] m-0 text-balance">
          <span className="block">Limits control how much.</span>{" "}
          <span className="block">Guardify also controls where.</span>
        </h1>
        <p className="m-0 mx-auto mt-3 lg:mt-6 max-w-[38rem] text-sm lg:text-lg text-pretty">
          An AI agent pays invoices from this smart contract wallet. The wallet enforces a daily cap, asks the owner
          about large payments, and refuses contracts whose code hasn&apos;t been verified.
        </p>
      </section>

      <div className="relative w-full max-w-6xl mx-auto px-4 sm:px-6 flex flex-col gap-3 lg:gap-5">
        {/* Live state */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-3 lg:gap-5">
          <Stat
            icon={CpuChipIcon}
            label="Agent"
            value={
              state.data ? (
                <span className="flex items-center gap-2.5">
                  {agentActive ? (paused ? "Paused" : "Active") : "Revoked"}
                  <span
                    className={`shrink-0 size-2.5 rounded-full ring-4 ${live ? "bg-success ring-success/15" : "bg-error ring-error/15"}`}
                  />
                </span>
              ) : (
                <span className="loading loading-dots loading-sm" />
              )
            }
          >
            {agent && agentActive ? (
              <>
                <AddressLink address={agent} />{" "}
                <span className="whitespace-nowrap">
                  until {new Date(Number(expiry) * 1000).toISOString().slice(0, 10)}
                </span>
              </>
            ) : state.data ? (
              "No key can spend from this wallet"
            ) : null}
          </Stat>
          <Stat icon={WalletIcon} label="Wallet balance" value={balance !== undefined ? `${usdc(balance)} USDC` : "…"}>
            <AddressLink address={WALLET} />
          </Stat>
          <Stat
            icon={ChartBarIcon}
            label="Spent in 24 h"
            value={
              spent !== undefined && cap !== undefined ? (
                <>
                  {usdc(spent)} <span className="font-normal text-base-content/65">/ {usdc(cap)} USDC</span>
                </>
              ) : (
                "…"
              )
            }
          >
            <div
              role="progressbar"
              aria-label="Daily cap used"
              aria-valuenow={Math.round(pct)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 rounded-full bg-base-300 overflow-hidden mb-1.5"
            >
              <div
                className={`h-full rounded-full transition-[width] duration-500 ${capTone}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            Fees included
          </Stat>
          <Stat
            icon={HandRaisedIcon}
            label="Approval above"
            value={threshold !== undefined ? `${usdc(threshold)} USDC` : "…"}
          >
            Paid outside the cap
          </Stat>
        </section>

        {/* Owner controls */}
        <section className="rounded-2xl lg:rounded-3xl bg-base-100 shadow-card pl-5 lg:pl-6 pr-3 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-base-content/80">
            Owner {owner ? <AddressLink address={owner} /> : "…"}
            {isOwner ? " · connected" : address ? " · the connected wallet isn't the owner" : " · connect it to act"}
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <button
              className="btn btn-secondary disabled:text-base-content/65"
              disabled={!isOwner || !!busy}
              onClick={() => send("pause", paused ? "unpause" : "pause")}
            >
              {busy === "pause" ? <span className="loading loading-spinner loading-sm" /> : null}
              {paused ? "Unpause wallet" : "Pause wallet"}
            </button>
            {!state.data ? null : agentActive ? (
              <button
                className="btn btn-error disabled:text-base-content/65"
                disabled={!isOwner || !!busy}
                onClick={() => send("revoke", "revokeAgent")}
              >
                {busy === "revoke" ? <span className="loading loading-spinner loading-sm" /> : null}
                Revoke agent
              </button>
            ) : (
              <button
                className="btn btn-success disabled:text-base-content/65"
                disabled={!isOwner || !!busy}
                onClick={() => send("restore", "setAgent", [restoreAgent, restoreExpiry])}
              >
                {busy === "restore" ? <span className="loading loading-spinner loading-sm" /> : null}
                Restore agent
              </button>
            )}
          </div>
        </section>

        <div className="grid gap-3 lg:gap-5 items-start lg:grid-cols-[1fr_24rem] lg:grid-rows-[auto_1fr]">
          {/* Pending approvals */}
          <Card
            title="Pending approvals"
            className={`lg:col-start-2 ${open.length > 0 ? "ring-2 ring-warning" : ""}`}
            aside={
              open.length > 0 ? (
                <span className="rounded-xl bg-warning/25 px-3 py-1 text-sm font-medium">{open.length} waiting</span>
              ) : (
                <span className="text-sm text-base-content/70">Nothing waiting</span>
              )
            }
          >
            {open.length > 0 && (
              <ul className="flex flex-col gap-2 mt-2">
                {open.map(q => (
                  <li
                    key={q.id}
                    className="rounded-2xl bg-warning/12 p-4 flex flex-wrap lg:flex-col lg:items-stretch items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xl font-semibold tracking-tight tabular-nums">{q.amount} USDC</div>
                      <div className="text-sm text-base-content/75">
                        to {nameOf(q.to)}
                        {q.memo && ` · invoice ${q.memo}`} · #{q.id}
                      </div>
                      {tooLarge(q) && (
                        <div className="text-sm text-error mt-1">
                          Can&apos;t be approved now: the wallet holds only {usdc(balance!)} USDC.
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <button
                        className="btn btn-success lg:grow disabled:text-base-content/65"
                        disabled={!isOwner || !!busy || tooLarge(q)}
                        onClick={() => send(`approve-${q.id}`, "approve", [BigInt(q.id)])}
                      >
                        {busy === `approve-${q.id}` ? <span className="loading loading-spinner loading-xs" /> : null}
                        Approve
                      </button>
                      <button
                        className="btn bg-base-100 border-base-300 lg:grow disabled:text-base-content/65"
                        disabled={!isOwner || !!busy}
                        onClick={() => send(`reject-${q.id}`, "reject", [BigInt(q.id)])}
                      >
                        {busy === `reject-${q.id}` ? <span className="loading loading-spinner loading-xs" /> : null}
                        Reject
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Activity */}
          <Card
            title="Activity"
            className="lg:col-start-1 lg:row-start-1 lg:row-span-2"
            aside={
              <div role="tablist" className="flex rounded-xl bg-base-200 p-1 text-sm">
                {(
                  [
                    ["reset", "This demo run"],
                    ["all", "All history"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={view === key}
                    className={`rounded-lg px-3.5 py-1 cursor-pointer ${
                      view === key
                        ? "bg-base-100 shadow-sm font-medium"
                        : "text-base-content/70 hover:text-base-content"
                    }`}
                    onClick={() => setView(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            }
          >
            {activity.error && (
              <div className="rounded-2xl bg-error/8 px-4 py-3 mt-2 text-sm text-error">
                Could not load activity: {String(activity.error.message)}
              </div>
            )}
            {!data && !activity.error && (
              <div className="px-3 py-3">
                <span className="loading loading-dots loading-md" />
              </div>
            )}
            {data && data.rows.length === 0 && (
              <div className="px-3 py-3 text-sm text-base-content/70">No activity yet.</div>
            )}
            <ul className="flex flex-col gap-1 mt-2">
              {data?.rows.map(row => {
                const { icon: Icon, mark, row: rowStyle } = toneStyle[row.tone];
                const link = txLink(row);
                return (
                  <li
                    key={row.id}
                    className={`flex items-center gap-3 sm:gap-3.5 rounded-2xl px-2 sm:px-3 py-2.5 ${rowStyle}`}
                  >
                    <span className={`shrink-0 size-9 rounded-xl flex items-center justify-center ${mark}`}>
                      <Icon className="size-4.5" strokeWidth={2} aria-hidden="true" />
                    </span>
                    <div className="grow min-w-0">
                      <div className={`font-medium leading-snug ${row.tone === "blocked" ? "text-error" : ""}`}>
                        {row.title}
                      </div>
                      <div className="text-xs text-base-content/70 mt-0.5 wrap-break-word">{row.detail}</div>
                    </div>
                    <div className="text-xs text-base-content/70 shrink-0 text-right tabular-nums">
                      {row.time ? formatTime(row.time) : ""}
                      <br />
                      {link ? (
                        <a
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Basescan <ArrowTopRightOnSquareIcon className="size-3" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="font-mono">{row.tx.slice(0, 10)}</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Contracts */}
          <Card
            title="Contracts and verdicts"
            className="lg:col-start-2"
            aside={
              quorum !== undefined && verifiers ? (
                <span className="text-sm text-base-content/70">
                  {quorum} of {verifiers.length} must match
                </span>
              ) : null
            }
          >
            {data && data.contracts.length === 0 && (
              <div className="px-3 py-3 text-sm text-base-content/70">No contracts checked yet.</div>
            )}
            <ul className="flex flex-col gap-2 mt-2">
              {data?.contracts.map(c => {
                const matches = c.verdicts.filter(v => isMatch(v.verdict)).length;
                const Icon = c.allowed ? CheckIcon : NoSymbolIcon;
                return (
                  <li key={c.subject} className="rounded-2xl bg-base-200 p-4 flex flex-col gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-semibold">{c.label ?? shortAddress(c.subject)}</div>
                        <div className="text-xs text-base-content/70">
                          <AddressLink address={c.subject} />
                        </div>
                      </div>
                      <div
                        className={`inline-flex items-center gap-1.5 rounded-xl pl-2.5 pr-3 py-1 text-sm font-medium ${
                          c.allowed ? "bg-success text-success-content" : "bg-error text-error-content"
                        }`}
                      >
                        <Icon className="size-4" strokeWidth={2.2} aria-hidden="true" />
                        {c.allowed ? "Allowed" : "Blocked"}
                      </div>
                    </div>
                    {c.verdicts.length > 0 && (
                      <div className="grid grid-cols-3 gap-1.5">
                        {c.verdicts.map(v => (
                          <div
                            key={v.verifier}
                            title={v.verifier}
                            className="rounded-xl bg-base-100 px-2.5 py-2 min-w-0 text-center"
                          >
                            <div className="text-xs text-base-content/70 first-letter:uppercase truncate">
                              {verifierName(v.verifier)}
                            </div>
                            <div
                              className={`text-sm font-medium truncate ${isMatch(v.verdict) ? "text-success" : "text-error"}`}
                            >
                              {v.verdict}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="text-xs text-base-content/70">
                      {c.verdicts.length === 0
                        ? `${c.reason} · no verifier results`
                        : `${c.reason} · ${matches} of ${c.verdicts.length} verifiers match`}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <div className="text-xs text-base-content/65 text-center">
          {data
            ? `Data: ${data.source} · block ${data.head}${data.fork ? ` · local fork of Base Sepolia at ${data.forkBlock}` : ""}`
            : ""}
        </div>
      </div>
    </div>
  );
}
