// End-to-end test of the verifier service on a local anvil chain (docs/verifier-api.md §8).
// Spawns anvil, deploys the contracts from forge's `out/`, runs 3 verifier instances over real HTTP and
// drives the 402 → pay → attest flow with the agent paying from its AgentWallet. Uses throwaway keys only.
// Usage: (after `forge build` in packages/foundry) yarn workspace @guardify/verifier e2e:anvil
import { spawn, type ChildProcess } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  http,
  parseAbi,
  type Abi,
  type Account,
  type Hex,
} from "viem";
import { foundry } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { SolidityMetadataContract } from "@ethereum-sourcify/lib-sourcify";
import { viemChainPort } from "../src/chain.js";
import { LocalSolc, makeComparator } from "../src/compare.js";
import { createApp } from "../src/server.js";
import { VerifierService } from "../src/service.js";
import { Store } from "../src/store.js";

const PORT = 8547;
const RPC = `http://127.0.0.1:${PORT}`;
const root = resolve(import.meta.dirname, "../../..");
const out = join(root, "packages/foundry/out");
const compilerCache = join(root, "packages/verifier/.compilers");
const FEE = 100_000n;

const artifact = (file: string, name: string) => JSON.parse(readFileSync(join(out, file, `${name}.json`), "utf8"));

function bundle(file: string, name: string) {
  const metadata: string = artifact(file, name).rawMetadata;
  const sources = Object.keys(JSON.parse(metadata).sources).map(path => ({
    path,
    content: readFileSync(join(root, "packages/foundry", path), "utf8"),
  }));
  return { metadata, sources };
}

/** Recompiles a bundle with one source edited and returns the new metadata (for the PartialMatch case). */
async function variant(b: ReturnType<typeof bundle>, edit: (s: string) => string) {
  const mc = new SolidityMetadataContract(JSON.parse(b.metadata), b.sources);
  await mc.createCompilation(new LocalSolc(compilerCache));
  const input = structuredClone(mc.solcJsonInput!);
  const target = Object.keys(JSON.parse(b.metadata).settings.compilationTarget)[0];
  const name = JSON.parse(b.metadata).settings.compilationTarget[target];
  const src = input.sources[target] as { content: string };
  src.content = edit(src.content);
  input.settings.outputSelection = { "*": { "*": ["metadata"] } };
  const outJson = await new LocalSolc(compilerCache).compile(JSON.parse(b.metadata).compiler.version, input);
  const metadata = (outJson.contracts[target][name] as { metadata: string }).metadata;
  const sources = b.sources.map(s => (s.path === target ? { ...s, content: src.content } : s));
  return { metadata, sources };
}

async function waitForRpc() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(RPC, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId" }) });
      if (r.ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error("anvil did not start");
}

let anvil: ChildProcess | undefined;
const servers: { close: () => void }[] = [];
const dataDir = mkdtempSync(join(tmpdir(), "guardify-e2e-"));

async function main() {
  anvil = spawn("anvil", ["--port", String(PORT), "--silent"], { stdio: "ignore" });
  await waitForRpc();

  const pub = createPublicClient({ chain: foundry, transport: http(RPC) });
  const [deployerAddr] = await createWalletClient({ chain: foundry, transport: http(RPC) }).getAddresses();
  const owner = createWalletClient({ chain: foundry, transport: http(RPC), account: deployerAddr });
  const fresh = async () => {
    const acc = privateKeyToAccount(generatePrivateKey());
    await pub.request({ method: "anvil_setBalance" as never, params: [acc.address, "0x56BC75E2D63100000"] as never });
    return acc;
  };
  const agentAcc = await fresh();
  const verifierAccs = [await fresh(), await fresh(), await fresh()];
  const agent = createWalletClient({ chain: foundry, transport: http(RPC), account: agentAcc });

  const deploy = async (file: string, name: string, args: unknown[] = []) => {
    const a = artifact(file, name);
    const hash = await owner.deployContract({ abi: a.abi as Abi, bytecode: a.bytecode.object as Hex, args });
    const r = await pub.waitForTransactionReceipt({ hash });
    return r.contractAddress!;
  };
  const send = async (client: typeof owner | typeof agent, to: Hex, data: Hex) => {
    const hash = await client.sendTransaction({ to, data, account: client.account as Account, chain: foundry });
    const r = await pub.waitForTransactionReceipt({ hash });
    assert.equal(r.status, "success", `tx to ${to} reverted`);
    return hash;
  };

  // ── contracts
  const usdc = await deploy("Mocks.sol", "MockUSDC");
  const registry = await deploy("VerificationRegistry.sol", "VerificationRegistry");
  const block = await pub.getBlock();
  const wallet = await deploy("AgentWallet.sol", "AgentWallet", [deployerAddr, registry, agentAcc.address, block.timestamp + 86_400n]);
  const escrow = await deploy("DemoEscrow.sol", "DemoEscrow", [usdc, 42n, 86_400n]);
  const fake = await deploy("FakeEscrow.sol", "FakeEscrow", [usdc, 42n, 86_400n]);
  const impl = await deploy("Mocks.sol", "SimpleImpl");
  const proxy = await deploy("ERC1967Proxy.sol", "ERC1967Proxy", [
    impl,
    encodeFunctionData({ abi: parseAbi(["function setValue(uint256)"]), args: [1n] }),
  ]);

  const walletAbi = parseAbi([
    "function setVerifiers(address[],uint8)",
    "function setTokenPolicy(address,uint256,uint256)",
    "function pay(address,address,uint256,bytes32) returns (uint256)",
    "function isAllowed(address) view returns (bool,uint8)",
  ]);
  await send(owner, wallet, encodeFunctionData({ abi: walletAbi, functionName: "setVerifiers", args: [verifierAccs.map(a => a.address), 2] }));
  await send(owner, wallet, encodeFunctionData({ abi: walletAbi, functionName: "setTokenPolicy", args: [usdc, 20_000_000n, 10_000_000n] }));
  await send(owner, usdc, encodeFunctionData({ abi: parseAbi(["function mint(address,uint256)"]), functionName: "mint", args: [wallet, 100_000_000n] }));

  // ── 3 verifier instances over HTTP
  const compare = makeComparator(compilerCache);
  const urls = verifierAccs.map((acc, i) => {
    const port = 18701 + i;
    const service = new VerifierService({
      config: {
        verifierId: `e2e-v${i + 1}`,
        address: acc.address,
        chainId: foundry.id,
        rpcUrl: RPC,
        registry,
        usdc,
        payTo: deployerAddr as Hex,
        fee: FEE,
        publicUrl: `http://localhost:${port}`,
      },
      store: new Store(join(dataDir, `v${i + 1}`)),
      chain: viemChainPort({ rpcUrl: RPC, chainId: foundry.id, registry, account: acc }),
      compare,
    });
    servers.push(serve({ fetch: createApp(service).fetch, port }));
    return `http://localhost:${port}`;
  });

  const post = async (url: string, body: unknown) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };

  /** The agent's side of the flow: request, pay from the wallet, report the tx, poll. */
  async function verifyWith(url: string, address: Hex, b: { metadata: string; sources: unknown[] }) {
    const t0 = performance.now();
    const req = await post(`${url}/v1/verify`, { chainId: foundry.id, address, wallet, ...b });
    if (req.status === 200) return { ...req.body, httpStatus: 200 };
    assert.equal(req.status, 402, JSON.stringify(req.body));
    const p = req.body.payment;
    const payTx = await send(
      agent,
      wallet,
      encodeFunctionData({ abi: walletAbi, functionName: "pay", args: [p.token, p.payTo, BigInt(p.amount), p.memo] }),
    );
    const accepted = await post(`${url}/v1/verify/${req.body.requestId}/payment`, { txHash: payTx });
    assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
    for (;;) {
      const s = (await (await fetch(`${url}/v1/verify/${req.body.requestId}`)).json()) as any;
      if (s.status === "done" || s.status === "failed") {
        return { ...s, httpStatus: 402, seconds: ((performance.now() - t0) / 1000).toFixed(1) };
      }
      await new Promise(r => setTimeout(r, 250));
    }
  }

  const isAllowed = async (a: Hex) =>
    pub.readContract({ address: wallet, abi: walletAbi, functionName: "isAllowed", args: [a] });
  const demo = bundle("DemoEscrow.sol", "DemoEscrow");
  const results: string[] = [];
  const record = (label: string, r: any) => {
    results.push(`${label.padEnd(34)} ${String(r.verdict ?? r.error?.code).padEnd(13)} flags=${r.flags ?? "-"} ${r.seconds ? r.seconds + "s" : "(cached)"}`);
  };

  // Before: nothing attested
  assert.deepEqual(await isAllowed(escrow), [false, 6]);

  // 1. Missing source → 422 before any 402
  const missing = await post(`${urls[0]}/v1/verify`, { chainId: foundry.id, address: escrow, wallet, metadata: demo.metadata, sources: demo.sources.slice(1) });
  assert.equal(missing.status, 422);
  assert.equal(missing.body.error.code, "missing_sources");
  results.push(`${"missing source file".padEnd(34)} 422 missing_sources (no 402, no fee)`);

  // 2. DemoEscrow with its own sources → FullMatch × 3 → Verified
  for (const [i, url] of urls.entries()) {
    const r = await verifyWith(url, escrow, demo);
    assert.equal(r.status, "done", JSON.stringify(r));
    assert.equal(r.verdict, "FullMatch");
    record(`DemoEscrow via v${i + 1}`, r);
  }
  assert.deepEqual(await isAllowed(escrow), [true, 2]);

  // 3. FakeEscrow advertising DemoEscrow's sources → Mismatch × 3 → still BelowQuorum
  for (const [i, url] of urls.entries()) {
    const r = await verifyWith(url, fake, demo);
    assert.equal(r.verdict, "Mismatch");
    record(`FakeEscrow (DemoEscrow src) via v${i + 1}`, r);
  }
  assert.deepEqual(await isAllowed(fake), [false, 6]);

  // 4. Same request again → free cache hit
  const cached = await verifyWith(urls[0], escrow, demo);
  assert.equal(cached.httpStatus, 200);
  assert.equal(cached.cached, true);
  record("DemoEscrow again via v1", cached);

  // 5. One comment changed → PartialMatch
  const edited = await variant(demo, s => s.replace("/// @title DemoEscrow", "/// @title DemoEscrow (comment edited)"));
  const partial = await verifyWith(urls[0], escrow, edited);
  assert.equal(partial.verdict, "PartialMatch");
  record("DemoEscrow, comment edited, v1", partial);

  // 6. OZ ERC1967Proxy → match with FLAG_DELEGATECALL → DelegatingCode
  const proxyBundle = bundle("ERC1967Proxy.sol", "ERC1967Proxy");
  for (const [i, url] of urls.slice(0, 2).entries()) {
    const r = await verifyWith(url, proxy, proxyBundle);
    assert.equal(r.verdict, "FullMatch");
    assert.equal(r.flags, 1);
    record(`ERC1967Proxy via v${i + 1}`, r);
  }
  assert.deepEqual(await isAllowed(proxy), [false, 5]);

  console.log("\nverifier e2e on anvil: all checks passed\n");
  for (const line of results) console.log("  " + line);
  console.log(`\n  isAllowed: DemoEscrow (true, Verified) · FakeEscrow (false, BelowQuorum) · proxy (false, DelegatingCode)`);
}

try {
  await main();
} finally {
  servers.forEach(s => s.close());
  anvil?.kill();
  rmSync(dataDir, { recursive: true, force: true });
}
