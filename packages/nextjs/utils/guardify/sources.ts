import type { FailedTx, RawLog } from "./activity";
import { BASE_SEPOLIA_ID, DEPLOY_BLOCK, REGISTRY, WALLET } from "./config";
import "server-only";
import { type Address, type Hex, type PublicClient, createPublicClient, getAddress, http, isAddressEqual } from "viem";
import { baseSepolia, foundry } from "viem/chains";

/**
 * Server-side data for the dashboard: the wallet's and the registry's logs, and the transactions to the wallet that
 * reverted (D7: a blocked attempt is a failed tx, with no log). Each failed tx is replayed at the block before it to
 * get the revert data, which the page decodes. The explorer key stays on the server.
 *
 * Sources, in order: Etherscan v2 (needs ETHERSCAN_API_KEY), then Blockscout (no key). On a local anvil fork the
 * explorer covers history up to the fork block and the fork's own RPC covers the blocks after it.
 */

export type History = {
  logs: RawLog[];
  failed: FailedTx[];
  source: string;
  /** why an earlier source was skipped, if one was */
  fallback?: string;
  head: bigint;
  forkBlock?: bigint;
};

const BASE_RPC = process.env.BASE_SEPOLIA_RPC || process.env.NEXT_PUBLIC_BASE_SEPOLIA_RPC || "https://sepolia.base.org";
const FORK_RPC = process.env.GUARDIFY_FORK_RPC || "http://127.0.0.1:8545";
export const IS_FORK = process.env.NEXT_PUBLIC_GUARDIFY_FORK === "true";

export const baseClient = createPublicClient({ chain: baseSepolia, transport: http(BASE_RPC) }) as PublicClient;
export const forkClient = createPublicClient({ chain: foundry, transport: http(FORK_RPC) }) as PublicClient;
/** The chain the page talks to. */
export const liveClient = IS_FORK ? forkClient : baseClient;

type ExplorerRow = Record<string, unknown>;

type Explorer = { name: string; url: (params: Record<string, string>) => string };

function explorers(): Explorer[] {
  const list: Explorer[] = [];
  const key = process.env.ETHERSCAN_API_KEY;
  if (key) {
    list.push({
      name: "etherscan",
      url: p =>
        `https://api.etherscan.io/v2/api?${new URLSearchParams({ chainid: String(BASE_SEPOLIA_ID), ...p, apikey: key })}`,
    });
  }
  list.push({ name: "blockscout", url: p => `https://base-sepolia.blockscout.com/api?${new URLSearchParams(p)}` });
  return list;
}

/** One explorer call. If the explorer says we are over its rate limit, waits a little over a second and retries once. */
async function explorerCall(ex: Explorer, params: Record<string, string>): Promise<ExplorerRow[]> {
  try {
    return await explorerCallOnce(ex, params);
  } catch (err) {
    if (!/rate limit|HTTP 429/i.test((err as Error).message)) throw err;
    await new Promise(resolve => setTimeout(resolve, 1_100 + Math.random() * 400));
    return explorerCallOnce(ex, params);
  }
}

async function explorerCallOnce(ex: Explorer, params: Record<string, string>): Promise<ExplorerRow[]> {
  const res = await fetch(ex.url(params), { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${ex.name} HTTP ${res.status}`);
  const body = (await res.json()) as { status?: string; message?: string; result?: unknown };
  if (Array.isArray(body.result)) return body.result as ExplorerRow[];
  // "No records found" / "No transactions found" come back as status 0 with an empty or string result
  if (/no (records|transactions|logs) found/i.test(`${body.message} ${body.result}`)) return [];
  throw new Error(
    `${ex.name}: ${body.message ?? "error"} ${typeof body.result === "string" ? body.result.slice(0, 80) : ""}`,
  );
}

/** Hex ("0x1a") or decimal strings. Etherscan writes a zero log index as "0x". */
export const num = (v: unknown): bigint => (v === "0x" || v === "" || v == null ? 0n : BigInt(v as string));

async function explorerLogs(ex: Explorer, address: Address, from: bigint, to: bigint): Promise<RawLog[]> {
  const out: RawLog[] = [];
  const pageSize = 1000;
  for (let page = 1; page <= 10; page++) {
    const rows = await explorerCall(ex, {
      module: "logs",
      action: "getLogs",
      address,
      fromBlock: from.toString(),
      toBlock: to.toString(),
      page: String(page),
      offset: String(pageSize),
    });
    for (const r of rows) {
      out.push({
        address: getAddress(r.address as string),
        topics: (r.topics as (Hex | null)[]).filter((t): t is Hex => !!t),
        data: r.data as Hex,
        blockNumber: num(r.blockNumber),
        logIndex: Number(num(r.logIndex ?? "0x0")),
        txHash: r.transactionHash as Hex,
        timestamp: Number(num(r.timeStamp)),
      });
    }
    if (rows.length < pageSize) break;
  }
  return out;
}

async function explorerFailed(ex: Explorer, from: bigint, to: bigint): Promise<FailedTx[]> {
  const rows = await explorerCall(ex, {
    module: "account",
    action: "txlist",
    address: WALLET,
    startblock: from.toString(),
    endblock: to.toString(),
    sort: "asc",
    page: "1",
    offset: "1000",
  });
  return rows
    .filter(r => r.isError === "1" && typeof r.to === "string" && isAddressEqual(r.to as Address, WALLET))
    .map(r => ({
      hash: r.hash as Hex,
      from: getAddress(r.from as string),
      input: r.input as Hex,
      blockNumber: num(r.blockNumber),
      timestamp: Number(num(r.timeStamp)),
      gas: num(r.gas ?? "1000000"),
    }));
}

/** Revert data from a viem error, wherever the RPC put it. */
export function revertData(err: unknown): Hex | undefined {
  let e = err as { data?: unknown; cause?: unknown } | undefined;
  for (let i = 0; e && i < 10; i++) {
    if (typeof e.data === "string" && e.data.startsWith("0x")) return e.data as Hex;
    if (e.data && typeof (e.data as { data?: unknown }).data === "string") return (e.data as { data: Hex }).data;
    e = e.cause as typeof e;
  }
  return undefined;
}

const replayCache = new Map<Hex, Hex | undefined>();

/** Replays a failed tx at the block before it. Same sender, calldata and gas, so the same check fails. */
async function replay(client: PublicClient, tx: FailedTx & { gas?: bigint }): Promise<Hex | undefined> {
  if (replayCache.has(tx.hash)) return replayCache.get(tx.hash);
  let data: Hex | undefined;
  try {
    await client.call({ account: tx.from, to: WALLET, data: tx.input, gas: tx.gas, blockNumber: tx.blockNumber - 1n });
    data = undefined; // no longer reverts at that state: leave it undecoded
  } catch (err) {
    data = revertData(err);
  }
  replayCache.set(tx.hash, data);
  return data;
}

async function fromExplorer(
  to: bigint,
): Promise<{ logs: RawLog[]; failed: (FailedTx & { gas?: bigint })[]; source: string; fallback?: string }> {
  const errors: string[] = [];
  for (const ex of explorers()) {
    try {
      const [walletLogs, registryLogs, failed] = await Promise.all([
        explorerLogs(ex, WALLET, DEPLOY_BLOCK, to),
        explorerLogs(ex, REGISTRY, DEPLOY_BLOCK, to),
        explorerFailed(ex, DEPLOY_BLOCK, to),
      ]);
      return {
        logs: [...walletLogs, ...registryLogs],
        failed,
        source: ex.name,
        fallback: errors.length ? errors.join("; ") : undefined,
      };
    } catch (err) {
      errors.push((err as Error).message);
    }
  }
  throw new Error(`no explorer answered: ${errors.join("; ")}`);
}

/** Logs and failed wallet txs in [from, to] read straight from a node with no block-range limit (a local fork). */
async function fromNode(client: PublicClient, from: bigint, to: bigint) {
  if (from > to) return { logs: [] as RawLog[], failed: [] as FailedTx[] };
  const times = new Map<bigint, number>();
  const logs: RawLog[] = [];
  const failed: (FailedTx & { gas?: bigint })[] = [];
  for (let n = from; n <= to; n++) {
    const block = await client.getBlock({ blockNumber: n, includeTransactions: true });
    times.set(n, Number(block.timestamp));
    for (const tx of block.transactions) {
      if (!tx.to || !isAddressEqual(tx.to, WALLET)) continue;
      const receipt = await client.getTransactionReceipt({ hash: tx.hash });
      if (receipt.status === "reverted")
        failed.push({
          hash: tx.hash,
          from: tx.from,
          input: tx.input,
          blockNumber: n,
          timestamp: Number(block.timestamp),
          gas: tx.gas,
        });
    }
  }
  const raw = await client.getLogs({ address: [WALLET, REGISTRY], fromBlock: from, toBlock: to });
  for (const l of raw) {
    logs.push({
      address: l.address,
      topics: l.topics as Hex[],
      data: l.data,
      blockNumber: l.blockNumber,
      logIndex: l.logIndex,
      txHash: l.transactionHash,
      timestamp: times.get(l.blockNumber) ?? 0,
    });
  }
  return { logs, failed };
}

let cached: { at: number; value: Promise<History> } | undefined;
// Per server instance. One history load is three explorer calls, exactly Etherscan's free limit of 3 per second.
const TTL_MS = 4_000;

/** Full history since the wallet's deployment, cached for a few seconds. */
export function getHistory(): Promise<History> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  const value = loadHistory();
  cached = { at: Date.now(), value };
  value.catch(() => (cached = undefined));
  return value;
}

/** Highest block whose logs the explorers have indexed is close to the head; use the node's head as the bound. */
async function loadHistory(): Promise<History> {
  if (!IS_FORK) {
    const head = await baseClient.getBlockNumber();
    const ex = await fromExplorer(head);
    const failed = await Promise.all(ex.failed.map(async f => ({ ...f, revertData: await replay(baseClient, f) })));
    return { logs: sortLogs(ex.logs), failed, source: ex.source, fallback: ex.fallback, head };
  }
  const info = (await forkClient.request({ method: "anvil_nodeInfo" as never })) as {
    forkConfig?: { forkBlockNumber?: number };
  };
  const forkBlock = BigInt(info.forkConfig?.forkBlockNumber ?? 0);
  const head = await forkClient.getBlockNumber();
  const [ex, local] = await Promise.all([fromExplorer(forkBlock), fromNode(forkClient, forkBlock + 1n, head)]);
  const failed = [
    ...(await Promise.all(ex.failed.map(async f => ({ ...f, revertData: await replay(baseClient, f) })))),
    ...(await Promise.all(local.failed.map(async f => ({ ...f, revertData: await replay(forkClient, f) })))),
  ];
  return {
    logs: sortLogs([...ex.logs, ...local.logs]),
    failed,
    source: `${ex.source} + fork node`,
    fallback: ex.fallback,
    head,
    forkBlock,
  };
}

function sortLogs(logs: RawLog[]): RawLog[] {
  return logs.sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);
}
