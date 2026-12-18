import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  TransactionReceiptNotFoundError,
  type Account,
  type Chain,
  type Hex,
} from "viem";
import { registryAbi, VERDICT_CODE, type Verdict } from "./abi.js";
import type { ReceiptLike } from "./payment.js";

/** Everything the service needs from the chain. Stubbed in unit tests. */
export interface ChainPort {
  getCode(address: Hex): Promise<Hex | undefined>;
  /** undefined while the tx is not mined */
  getReceipt(txHash: Hex): Promise<(ReceiptLike & { blockNumber: bigint }) | undefined>;
  getBlockTimestamp(blockNumber: bigint): Promise<number>;
  attest(args: { codeHash: Hex; address: Hex; sourceHash: Hex; verdict: Verdict; flags: number; uri: string }): Promise<Hex>;
}

export const codeHashOf = (code: Hex) => keccak256(code);

export function viemChainPort(opts: { rpcUrl: string; chainId: number; registry: Hex; account: Account }): ChainPort {
  const chain: Chain = {
    id: opts.chainId,
    name: `chain-${opts.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [opts.rpcUrl] } },
  };
  const pub = createPublicClient({ chain, transport: http(opts.rpcUrl) });
  const wallet = createWalletClient({ chain, transport: http(opts.rpcUrl), account: opts.account });

  return {
    async getCode(address) {
      return pub.getCode({ address });
    },
    async getReceipt(txHash) {
      try {
        const r = await pub.getTransactionReceipt({ hash: txHash });
        return { status: r.status, logs: r.logs, blockNumber: r.blockNumber };
      } catch (err) {
        if (err instanceof TransactionReceiptNotFoundError) return undefined;
        throw err;
      }
    },
    async getBlockTimestamp(blockNumber) {
      const b = await pub.getBlock({ blockNumber });
      return Number(b.timestamp);
    },
    async attest({ codeHash, address, sourceHash, verdict, flags, uri }) {
      const hash = await wallet.writeContract({
        address: opts.registry,
        abi: registryAbi,
        functionName: "attest",
        args: [codeHash, address, sourceHash, VERDICT_CODE[verdict], flags, uri],
      });
      const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      if (receipt.status !== "success") throw new Error(`attest reverted: ${hash}`);
      return hash;
    },
  };
}
