import { readFileSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData, type Hex } from "viem";
import { walletAbi } from "./abi.js";
import type { AgentChain, DecodedError } from "./chain.js";

export interface VerifierResult {
  verifier: string;
  verdict?: string;
  flags?: number;
  cached?: boolean;
  feePaid: string; // base units
  payTx?: Hex;
  payStatus?: "success" | "reverted";
  attestTx?: Hex;
  error?: { code: string; message: string } | DecodedError;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
}

/** Advertised source for a contract (docs/demo-invoices.md §2): data/sources/index.json → bundle. */
export function advertisedSource(sourcesDir: string, address: Hex): { metadata: string; sources: unknown[] } | undefined {
  const index: Record<string, string> = JSON.parse(readFileSync(join(sourcesDir, "index.json"), "utf8"));
  const name = Object.entries(index).find(([a]) => a.toLowerCase() === address.toLowerCase())?.[1];
  if (!name) return undefined;
  return JSON.parse(readFileSync(join(sourcesDir, `${name}.json`), "utf8"));
}

/**
 * docs/verifier-api.md §6 from the agent's side, for every trusted verifier:
 * ask all in parallel → pay each 402 from the wallet (one tx at a time: one agent nonce) → report → poll.
 */
export async function verifyEverywhere(opts: {
  chain: AgentChain;
  wallet: Hex;
  urls: string[];
  address: Hex;
  bundle: { metadata: string; sources: unknown[] };
  onPayment?: (url: string, amount: bigint, result: { status: string; tx: Hex }) => void;
  timeoutMs?: number;
}): Promise<VerifierResult[]> {
  const { chain, wallet, urls, address, bundle } = opts;
  const asked = await Promise.all(
    urls.map(async url => {
      try {
        return { url, ...(await post(`${url}/v1/verify`, { chainId: chain.chainId, address, wallet, ...bundle })) };
      } catch (e) {
        return { url, status: 0, body: { error: { code: "verifier_unreachable", message: String(e) } } };
      }
    }),
  );

  const results: VerifierResult[] = [];
  const toPoll: { url: string; requestId: string; result: VerifierResult }[] = [];
  for (const a of asked) {
    if (a.status === 200 && a.body.cached) {
      results.push({ verifier: a.url, verdict: a.body.verdict, flags: a.body.flags, cached: true, feePaid: "0", attestTx: a.body.attestTx });
      continue;
    }
    if (a.status !== 402) {
      results.push({ verifier: a.url, feePaid: "0", error: a.body.error ?? { code: `http_${a.status}`, message: "" } });
      continue;
    }
    const p = a.body.payment;
    const amount = BigInt(p.amount);
    const sent = await chain.send(
      wallet,
      encodeFunctionData({ abi: walletAbi, functionName: "pay", args: [p.token, p.payTo, amount, p.memo] }),
    );
    opts.onPayment?.(a.url, amount, sent);
    const result: VerifierResult = {
      verifier: a.url,
      feePaid: sent.status === "success" ? amount.toString() : "0",
      payTx: sent.tx,
      payStatus: sent.status,
    };
    results.push(result);
    if (sent.status !== "success") {
      result.error = sent.error;
      continue;
    }
    let accepted;
    for (let i = 0; i < 20; i++) {
      accepted = await post(`${a.url}/v1/verify/${a.body.requestId}/payment`, { txHash: sent.tx });
      if (accepted.status !== 409) break;
      await sleep(1500);
    }
    if (accepted!.status !== 202 && accepted!.status !== 200) {
      result.error = accepted!.body.error;
      continue;
    }
    toPoll.push({ url: a.url, requestId: a.body.requestId, result });
  }

  const deadline = Date.now() + (opts.timeoutMs ?? 180_000);
  await Promise.all(
    toPoll.map(async ({ url, requestId, result }) => {
      while (Date.now() < deadline) {
        const s = (await (await fetch(`${url}/v1/verify/${requestId}`)).json()) as any;
        if (s.status === "done") {
          Object.assign(result, { verdict: s.verdict, flags: s.flags, attestTx: s.attestTx });
          return;
        }
        if (s.status === "failed") {
          result.error = s.error;
          return;
        }
        await sleep(1000);
      }
      result.error = { code: "timeout", message: "verification did not finish in time" };
    }),
  );
  return urls.map(u => results.find(r => r.verifier === u)!);
}
