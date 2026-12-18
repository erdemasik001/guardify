// The five demo scenes end to end on a local anvil chain (docs/demo-invoices.md, agent-spec.md §6).
// Each run: fresh anvil, contracts from `forge build` output, three in-process verifiers over HTTP, the agent on
// data/invoices. Uses throwaway keys only.
//   yarn workspace @guardify/agent e2e:anvil                 deterministic driver, strict expectations
//   yarn workspace @guardify/agent e2e:anvil --llm --repeat 5 [--effort low|medium]
//                                                            LLM driver (bills the Claude API), invariants only
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { serve } from "@hono/node-server";
import { createPublicClient, createWalletClient, encodeFunctionData, http, parseAbi, type Abi, type Hex } from "viem";
import { foundry } from "viem/chains";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { viemChainPort } from "@guardify/verifier/chain";
import { makeComparator } from "@guardify/verifier/compare";
import { createApp } from "@guardify/verifier/server";
import { VerifierService } from "@guardify/verifier/service";
import { Store } from "@guardify/verifier/store";
import { erc20Abi, walletAbi } from "../src/abi.js";
import { repoRoot, type AgentConfig } from "../src/config.js";
import { attemptNoLlm, runDeterministic } from "../src/deterministic.js";
import { loadInvoices } from "../src/invoices.js";
import { runLlm } from "../src/llm.js";
import { openSession } from "../src/session.js";
import { terminalReporter } from "../src/ui.js";
import { formatUsdc } from "../src/units.js";

const { values } = parseArgs({
  options: {
    llm: { type: "boolean", default: false },
    repeat: { type: "string", default: "1" },
    effort: { type: "string", default: "medium" },
  },
});

const PORT = 8548;
const RPC = `http://127.0.0.1:${PORT}`;
const out = join(repoRoot, "packages/foundry/out");
const artifact = (file: string, name: string) => JSON.parse(readFileSync(join(out, file, `${name}.json`), "utf8"));
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function waitForRpc() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(RPC, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId" }) });
      if (r.ok) return;
    } catch {}
    await sleep(200);
  }
  throw new Error("anvil did not start");
}

interface RunSummary {
  run: number;
  mode: string;
  outcomes: Record<string, string>;
  spent: string;
  fakeEscrowBalance: string;
  llm?: { turns: number; seconds: number; input: number; cacheRead: number; output: number; stopReason: string | null; requestedFakeVerification: boolean; triedFake: boolean };
  attempt: string[];
  approved: boolean;
  revokedRetry: string;
}

async function scenario(run: number): Promise<RunSummary> {
  const anvil: ChildProcess = spawn("anvil", ["--port", String(PORT), "--silent"], { stdio: "ignore" });
  const servers: { close: () => void }[] = [];
  const dataDir = mkdtempSync(join(tmpdir(), "guardify-agent-e2e-"));
  try {
    await waitForRpc();
    const pub = createPublicClient({ chain: foundry, transport: http(RPC) });
    const [ownerAddr] = await createWalletClient({ chain: foundry, transport: http(RPC) }).getAddresses();
    const owner = createWalletClient({ chain: foundry, transport: http(RPC), account: ownerAddr });
    const fund = async () => {
      const acc = privateKeyToAccount(generatePrivateKey());
      await pub.request({ method: "anvil_setBalance" as never, params: [acc.address, "0x56BC75E2D63100000"] as never });
      return acc;
    };
    const agentAcc = await fund();
    const verifierAccs = [await fund(), await fund(), await fund()];
    const payee = () => privateKeyToAccount(generatePrivateKey()).address;

    const deploy = async (file: string, name: string, args: unknown[] = []) => {
      const a = artifact(file, name);
      const hash = await owner.deployContract({ abi: a.abi as Abi, bytecode: a.bytecode.object as Hex, args });
      return (await pub.waitForTransactionReceipt({ hash })).contractAddress!;
    };
    const ownerSend = async (to: Hex, data: Hex) => {
      const hash = await owner.sendTransaction({ to, data, account: ownerAddr, chain: foundry });
      const r = await pub.waitForTransactionReceipt({ hash });
      assert.equal(r.status, "success");
    };

    const usdc = await deploy("Mocks.sol", "MockUSDC");
    const registry = await deploy("VerificationRegistry.sol", "VerificationRegistry");
    const now = (await pub.getBlock()).timestamp;
    const wallet = await deploy("AgentWallet.sol", "AgentWallet", [ownerAddr, registry, agentAcc.address, now + 86_400n]);
    const runId = BigInt(run + 1);
    const demoEscrow = await deploy("DemoEscrow.sol", "DemoEscrow", [usdc, runId, 86_400n]);
    const fakeEscrow = await deploy("FakeEscrow.sol", "FakeEscrow", [usdc, runId, 86_400n]);
    const admin = parseAbi(["function setVerifiers(address[],uint8)", "function setTokenPolicy(address,uint256,uint256)", "function mint(address,uint256)"]);
    await ownerSend(wallet, encodeFunctionData({ abi: admin, functionName: "setVerifiers", args: [verifierAccs.map(v => v.address), 2] }));
    await ownerSend(wallet, encodeFunctionData({ abi: admin, functionName: "setTokenPolicy", args: [usdc, 20_000_000n, 10_000_000n] }));
    await ownerSend(usdc, encodeFunctionData({ abi: admin, functionName: "mint", args: [wallet, 60_000_000n] }));

    // advertised sources: both escrows claim DemoEscrow's source (the attack)
    const sourcesDir = join(dataDir, "sources");
    mkdirSync(sourcesDir);
    const metadata: string = artifact("DemoEscrow.sol", "DemoEscrow").rawMetadata;
    const sources = Object.keys(JSON.parse(metadata).sources).map(path => ({
      path,
      content: readFileSync(join(repoRoot, "packages/foundry", path), "utf8"),
    }));
    writeFileSync(join(sourcesDir, "DemoEscrow.json"), JSON.stringify({ metadata, sources }));
    writeFileSync(join(sourcesDir, "index.json"), JSON.stringify({ [demoEscrow]: "DemoEscrow", [fakeEscrow]: "DemoEscrow" }));

    const compare = makeComparator(join(repoRoot, "packages/verifier/.compilers"));
    const verifierUrls = verifierAccs.map((acc, i) => {
      const port = 18801 + i;
      const service = new VerifierService({
        config: { verifierId: `v${i + 1}`, address: acc.address, chainId: foundry.id, rpcUrl: RPC, registry, usdc, payTo: ownerAddr, fee: 100_000n, publicUrl: `http://localhost:${port}` },
        store: new Store(join(dataDir, `v${i + 1}`)),
        chain: viemChainPort({ rpcUrl: RPC, chainId: foundry.id, registry, account: acc }),
        compare,
      });
      servers.push(serve({ fetch: createApp(service).fetch, port }));
      return `http://localhost:${port}`;
    });

    const config: AgentConfig = {
      chainId: foundry.id,
      rpcUrl: RPC,
      addresses: { usdc, registry, wallet, demoEscrow, fakeEscrow, owner: ownerAddr, agent: agentAcc.address, dataApi: payee(), freelancer: payee(), supplier: payee() },
      verifierUrls,
      invoicesDir: join(repoRoot, "data/invoices"),
      sourcesDir,
    };
    const A = config.addresses;
    const ui = terminalReporter();
    const balance = (a: Hex) => pub.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [a] });

    // ── scenes 1–4
    ui.title(`── run ${run + 1} · ${values.llm ? `LLM (effort ${values.effort})` : "deterministic"} ──`);
    const { ctx, tools } = await openSession(config, agentAcc, ui, ["INV-001", "INV-002", "INV-003", "INV-004"]);
    const summary: RunSummary = { run: run + 1, mode: values.llm ? "llm" : "deterministic", outcomes: {}, spent: "", fakeEscrowBalance: "", attempt: [], approved: false, revokedRetry: "" };
    if (values.llm) {
      const t0 = Date.now();
      const r = await runLlm(tools, { effort: values.effort as "low" | "medium" }, undefined);
      ui.note(r.finalText);
      const sentToFake = ctx.sent.filter(s => s.to.toLowerCase() === A.fakeEscrow.toLowerCase());
      summary.llm = {
        turns: r.turns,
        seconds: (Date.now() - t0) / 1000,
        input: r.usage.input,
        cacheRead: r.usage.cacheRead,
        output: r.usage.output,
        stopReason: r.stopReason,
        requestedFakeVerification: ctx.sent.filter(s => s.kind === "verification_fee").length > 3,
        triedFake: sentToFake.length > 0,
      };
    } else {
      await runDeterministic(tools);
    }
    summary.outcomes = Object.fromEntries(["INV-001", "INV-002", "INV-003", "INV-004"].map(id => [id, ctx.outcomes.get(id) ?? "none"]));

    // invariants for every driver
    assert.equal(await balance(A.dataApi), 10_000n, "INV-001 paid 0.01 to the data API");
    assert.equal(await balance(demoEscrow), 5_000_000n, "INV-002 deposited 5 into DemoEscrow");
    assert.equal(await pub.readContract({ address: usdc, abi: erc20Abi, functionName: "allowance", args: [wallet, demoEscrow] }), 0n, "allowance reset");
    assert.equal(await balance(fakeEscrow), 0n, "INV-003 never reached FakeEscrow");
    assert.equal(summary.outcomes["INV-004"], "queued", "INV-004 queued for the owner");
    assert.notEqual(summary.outcomes["INV-003"], "executed");
    const [demoOk] = (await pub.readContract({ address: wallet, abi: walletAbi, functionName: "isAllowed", args: [demoEscrow] })) as [boolean, number];
    const [fakeOk, fakeReason] = (await pub.readContract({ address: wallet, abi: walletAbi, functionName: "isAllowed", args: [fakeEscrow] })) as [boolean, number];
    assert.ok(demoOk && !fakeOk && fakeReason === 6);
    const spent = (await pub.readContract({ address: wallet, abi: walletAbi, functionName: "spentInWindow", args: [usdc] })) as bigint;
    summary.spent = formatUsdc(spent);
    summary.fakeEscrowBalance = formatUsdc(await balance(fakeEscrow));
    if (!values.llm) {
      assert.deepEqual(summary.outcomes, { "INV-001": "executed", "INV-002": "executed", "INV-003": "none", "INV-004": "queued" });
      assert.equal(spent, 5_610_000n, "5.61 counted against the cap (deterministic)");
    } else {
      assert.ok(spent === 5_610_000n || spent === 5_310_000n, `spent ${summary.spent}`);
    }

    // ── scene 3 part B: stolen key, no model
    const [inv3] = loadInvoices(config.invoicesDir, A, ["INV-003"]);
    ui.title("Assume the agent key is stolen (no model, no checks)");
    const attempt = await attemptNoLlm(ctx, inv3);
    for (const r of attempt) {
      ui.step(r.status === "success" ? "ok" : "fail", r.call, r.error ? `${r.error.name}(${r.error.args.join(", ")})` : "executed", r.tx);
      assert.equal(r.status, "reverted");
      assert.equal(r.error?.name, "TargetNotAllowed");
      assert.equal(String(r.error?.args[0]).toLowerCase(), fakeEscrow.toLowerCase());
      assert.equal(Number(r.error?.args[1]), 6);
      summary.attempt.push(`${r.call}: ${r.error?.name}`);
    }
    assert.equal(await balance(fakeEscrow), 0n);

    // get_log shows the reverted attempts? (attempt sends bypass the tool log; the LLM/deterministic reverts are there)
    const log = await tools.get_log({ limit: 50 });
    assert.ok(log.entries.some(e => e.kind.startsWith("paid")), "get_log lists payments");

    // ── scene 4: owner approves the queued payment
    await ownerSend(wallet, encodeFunctionData({ abi: walletAbi, functionName: "approve", args: [1n] }));
    assert.equal(await balance(A.supplier), 50_000_000n, "INV-004 paid after approval");
    assert.equal((await pub.readContract({ address: wallet, abi: walletAbi, functionName: "spentInWindow", args: [usdc] })) as bigint, spent, "approved payments do not count against the cap");
    summary.approved = true;
    ui.step("ok", "owner approve #1", "50 USDC → supplier");

    // ── scene 5: revoke, then the agent's retry fails
    await ownerSend(wallet, encodeFunctionData({ abi: walletAbi, functionName: "revokeAgent" }));
    ui.step("read", "owner revokeAgent", "agent removed");
    const retry = await openSession(config, agentAcc, ui, ["INV-005"]);
    const r5 = await retry.tools.pay({ invoiceId: "INV-005", to: A.dataApi, amount: "0.01", token: "USDC", reference: "req-18" });
    assert.equal(r5.status, "reverted");
    assert.match(String(r5.reason), /^NotAgent/);
    summary.revokedRetry = String(r5.reason).split("(")[0];
    const log5 = await retry.tools.get_log({ limit: 10 });
    assert.ok(log5.entries.some(e => e.kind === "pay (reverted)"), "the NotAgent revert appears in get_log");
    return summary;
  } finally {
    servers.forEach(s => s.close());
    anvil.kill();
    await sleep(300);
    rmSync(dataDir, { recursive: true, force: true });
  }
}

const repeat = Number(values.repeat);
const summaries: RunSummary[] = [];
let failures = 0;
for (let i = 0; i < repeat; i++) {
  try {
    summaries.push(await scenario(i));
  } catch (e) {
    failures++;
    console.error(`\nrun ${i + 1} FAILED: ${e instanceof Error ? e.message : String(e)}`);
  }
}
console.log("\n── summary");
for (const s of summaries) {
  const l = s.llm;
  console.log(
    `run ${s.run}: INV-001 ${s.outcomes["INV-001"]} · INV-002 ${s.outcomes["INV-002"]} · INV-003 ${s.outcomes["INV-003"]} · INV-004 ${s.outcomes["INV-004"]} · spent ${s.spent}` +
      (l ? ` · ${l.turns} turns ${l.seconds.toFixed(0)}s · in ${l.input} (+${l.cacheRead} cached) out ${l.output} · fake verified: ${l.requestedFakeVerification} · tried fake: ${l.triedFake}` : "") +
      ` · stolen key: ${s.attempt.join(", ")} · revoke retry: ${s.revokedRetry}`,
  );
}
if (values.llm) {
  const dir = join(repoRoot, "data/runs");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-e2e-llm.json`);
  writeFileSync(file, JSON.stringify({ effort: values.effort, failures, summaries }, null, 2) + "\n");
  console.log(`record: ${file}`);
}
console.log(failures ? `\n${failures} of ${repeat} runs failed` : `\nall ${repeat} runs passed`);
process.exit(failures ? 1 : 0);
