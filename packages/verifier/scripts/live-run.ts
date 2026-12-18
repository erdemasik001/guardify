// Live paid verification run on Base Sepolia (Phase 2 acceptance). Plays the agent's side against the three running
// verifiers (`yarn start` first): for DemoEscrow and FakeEscrow it requests verification from v1–v3, pays each 402 from
// the AgentWallet with the agent keystore, and waits for the attestation. Writes the evidence to docs/evidence/.
// Usage: yarn workspace @guardify/verifier live-run
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseAbi, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { loadKeystoreAccount, readKeystorePassword } from "../src/keystore.js";

const root = resolve(import.meta.dirname, "../../..");
const cfg = JSON.parse(readFileSync(join(root, "packages/verifier/config/base-sepolia.json"), "utf8"));
const addrs = JSON.parse(readFileSync(join(root, "data/addresses.json"), "utf8"));
const index: Record<string, string> = JSON.parse(readFileSync(join(root, "data/sources/index.json"), "utf8"));
const rpc = process.env.RPC_URL ?? cfg.rpcUrl;
const urls: string[] = cfg.instances.map((i: { port: number }) => `http://localhost:${i.port}`);

const walletAbi = parseAbi([
  "function pay(address,address,uint256,bytes32) returns (uint256)",
  "function isAllowed(address) view returns (bool,uint8)",
]);
const erc20 = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const REASON = ["None", "ManualAllow", "Verified", "NoCode", "Flagged", "DelegatingCode", "BelowQuorum"];

const pub = createPublicClient({ chain: baseSepolia, transport: http(rpc) });
const agent = createWalletClient({
  chain: baseSepolia,
  transport: http(rpc),
  account: await loadKeystoreAccount("guardify-agent", readKeystorePassword()),
});

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const post = async (url: string, body: unknown) => {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, body: (await r.json()) as any };
};
const allowed = async (a: Hex) => {
  const [ok, reason] = await pub.readContract({ address: addrs.wallet, abi: walletAbi, functionName: "isAllowed", args: [a] });
  return { allowed: ok, reason: REASON[reason] };
};
const usdc = async (a: Hex) =>
  (await pub.readContract({ address: addrs.usdc, abi: erc20, functionName: "balanceOf", args: [a] })).toString();

async function verify(url: string, address: Hex) {
  const bundle = JSON.parse(readFileSync(join(root, "data/sources", `${index[address]}.json`), "utf8"));
  const t0 = performance.now();
  const req = await post(`${url}/v1/verify`, { chainId: 84532, address, wallet: addrs.wallet, ...bundle });
  if (req.status !== 402) throw new Error(`${url}: expected 402, got ${req.status} ${JSON.stringify(req.body)}`);
  const p = req.body.payment;
  const payTx = await agent.writeContract({
    address: addrs.wallet,
    abi: walletAbi,
    functionName: "pay",
    args: [p.token, p.payTo, BigInt(p.amount), p.memo],
  });
  await pub.waitForTransactionReceipt({ hash: payTx });
  let accepted;
  for (let i = 0; i < 20; i++) {
    accepted = await post(`${url}/v1/verify/${req.body.requestId}/payment`, { txHash: payTx });
    if (accepted.status !== 409) break;
    await sleep(1500);
  }
  if (accepted!.status !== 202) throw new Error(`${url}: payment refused ${JSON.stringify(accepted!.body)}`);
  for (;;) {
    const s = (await (await fetch(`${url}/v1/verify/${req.body.requestId}`)).json()) as any;
    if (s.status === "done" || s.status === "failed") {
      return {
        verifier: url,
        requestId: req.body.requestId,
        payTx,
        status: s.status,
        verdict: s.verdict,
        flags: s.flags,
        attestTx: s.attestTx,
        error: s.error,
        seconds: Number(((performance.now() - t0) / 1000).toFixed(1)),
      };
    }
    await sleep(1000);
  }
}

const targets = { DemoEscrow: addrs.demoEscrow as Hex, FakeEscrow: addrs.fakeEscrow as Hex };
const before = {
  walletUsdc: await usdc(addrs.wallet),
  ownerUsdc: await usdc(addrs.owner),
  DemoEscrow: await allowed(targets.DemoEscrow),
  FakeEscrow: await allowed(targets.FakeEscrow),
};
console.log("before", before);

const runs: Record<string, unknown[]> = {};
for (const [name, address] of Object.entries(targets)) {
  runs[name] = [];
  for (const url of urls) {
    const r = await verify(url, address);
    console.log(name, r.verifier, r.verdict ?? r.error?.code, `flags=${r.flags}`, `${r.seconds}s`);
    runs[name].push(r);
  }
}

const after = {
  walletUsdc: await usdc(addrs.wallet),
  ownerUsdc: await usdc(addrs.owner),
  DemoEscrow: await allowed(targets.DemoEscrow),
  FakeEscrow: await allowed(targets.FakeEscrow),
};
console.log("after", after);

const out = join(root, "docs/evidence");
mkdirSync(out, { recursive: true });
const file = join(out, "phase2-live-run.json");
writeFileSync(
  file,
  JSON.stringify({ chainId: 84532, date: new Date().toISOString(), addresses: addrs, before, runs, after }, null, 2) + "\n",
);
console.log(`wrote ${file}`);
