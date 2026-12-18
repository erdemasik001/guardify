import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  http,
  type Account,
  type Chain,
  type Hex,
  type Log,
  type PublicClient,
  type WalletClient,
} from "viem";
import { walletAbi } from "./abi.js";

export interface DecodedError {
  name: string;
  args: unknown[];
}

export interface SendResult {
  status: "success" | "reverted";
  tx: Hex;
  blockNumber: bigint;
  gasUsed: bigint;
  logs: Log[];
  error?: DecodedError;
}

/** Gas limit for agent transactions. Sent without a pre-simulation, so a refused call still lands on-chain (D7). */
export const AGENT_GAS = 400_000n;

export function chainOf(chainId: number, rpcUrl: string): Chain {
  return {
    id: chainId,
    name: `chain-${chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  };
}

/** Finds revert data in a viem error chain. */
export function revertData(err: unknown): Hex | undefined {
  let e = err as { data?: unknown; cause?: unknown } | undefined;
  for (let i = 0; e && i < 10; i++) {
    if (typeof e.data === "string" && e.data.startsWith("0x")) return e.data as Hex;
    e = e.cause as typeof e;
  }
  return undefined;
}

export function decodeRevert(data: Hex | undefined): DecodedError {
  if (!data || data === "0x") return { name: "Reverted", args: [] };
  try {
    const d = decodeErrorResult({ abi: walletAbi, data });
    return { name: d.errorName, args: [...(d.args ?? [])] };
  } catch {
    return { name: "UnknownError", args: [data.slice(0, 10)] };
  }
}

/** Public Base Sepolia RPC answers eth_getLogs for at most 200 blocks per request. */
export const LOG_RANGE = 200n;

/** Splits [from, to] into inclusive windows of at most `size` blocks. */
export function blockWindows(from: bigint, to: bigint, size = LOG_RANGE): [bigint, bigint][] {
  const out: [bigint, bigint][] = [];
  for (let start = from; start <= to; start += size) out.push([start, start + size - 1n < to ? start + size - 1n : to]);
  return out;
}

export class AgentChain {
  readonly pub: PublicClient;
  private readonly wallet: WalletClient;
  /** One agent key, one nonce sequence: transactions go out one at a time even when tools run in parallel. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly chainId: number,
    rpcUrl: string,
    readonly account: Account,
  ) {
    const chain = chainOf(chainId, rpcUrl);
    this.pub = createPublicClient({ chain, transport: http(rpcUrl) });
    this.wallet = createWalletClient({ chain, transport: http(rpcUrl), account });
  }

  /**
   * Sends a transaction with a fixed gas limit and no simulation, waits for the receipt, and on a revert replays
   * the call against the previous block to decode the custom error.
   */
  send(to: Hex, data: Hex): Promise<SendResult> {
    const next = this.queue.then(() => this.sendNow(to, data));
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async sendNow(to: Hex, data: Hex): Promise<SendResult> {
    const tx = await this.wallet.sendTransaction({
      to,
      data,
      gas: AGENT_GAS,
      account: this.account,
      chain: this.wallet.chain,
    });
    const r = await this.pub.waitForTransactionReceipt({ hash: tx, timeout: 120_000 });
    const result: SendResult = { status: r.status, tx, blockNumber: r.blockNumber, gasUsed: r.gasUsed, logs: r.logs };
    if (r.status === "reverted") {
      try {
        await this.pub.call({ account: this.account.address, to, data, blockNumber: r.blockNumber - 1n });
        result.error = { name: "Reverted", args: [] };
      } catch (e) {
        result.error = decodeRevert(revertData(e));
      }
    }
    return result;
  }
}
