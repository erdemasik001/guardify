import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { keccak256, toBytes, type Hex } from "viem";
import type { ChainPort } from "../src/chain.js";
import { VerifierUnavailable, type Comparator } from "../src/compare.js";
import { createApp } from "../src/server.js";
import { LIMITS, VerifierService } from "../src/service.js";
import { Store } from "../src/store.js";
import { FEE, PAY_TO, USDC, WALLET, paymentLog, transferLog } from "./helpers.js";

const bundle = JSON.parse(readFileSync(join(import.meta.dirname, "../../../data/sources/DemoEscrow.json"), "utf8"));
const TARGET = "0xE044F35D04Cd9183100226c9309f524E1C38dC61" as Hex;
const CODE = "0x6080604052f4" as Hex; // has a DELEGATECALL byte, no CBOR tail that fits
const T0 = 1_800_000_000;

type Receipt = NonNullable<Awaited<ReturnType<ChainPort["getReceipt"]>>>;

function setup(opts: { verdict?: Comparator } = {}) {
  let now = T0;
  const receipts = new Map<string, Receipt>();
  const attests: Parameters<ChainPort["attest"]>[0][] = [];
  const code = new Map<string, Hex>([[TARGET.toLowerCase(), CODE]]);
  let compares = 0;
  const chain: ChainPort = {
    getCode: async a => code.get(a.toLowerCase()),
    getReceipt: async h => receipts.get(h.toLowerCase()),
    getBlockTimestamp: async () => now,
    attest: async a => {
      attests.push(a);
      return `0x${"aa".repeat(31)}${attests.length.toString(16).padStart(2, "0")}` as Hex;
    },
  };
  const compare: Comparator =
    opts.verdict ??
    (async () => {
      compares++;
      return "FullMatch";
    });
  const service = new VerifierService({
    config: {
      verifierId: "t",
      address: "0x0000000000000000000000000000000000000001",
      chainId: 84532,
      rpcUrl: "http://unused",
      registry: "0x0000000000000000000000000000000000000002",
      usdc: USDC,
      payTo: PAY_TO,
      fee: FEE,
      publicUrl: "http://localhost:8701",
    },
    store: new Store(),
    chain,
    compare,
    now: () => now,
    sleep: async () => {},
  });
  const app = createApp(service);
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const pay = (memo: Hex, txHash: Hex, logs = [paymentLog({ memo }), transferLog()]) =>
    receipts.set(txHash.toLowerCase(), { status: "success", logs, blockNumber: 1n });
  return {
    service,
    call,
    pay,
    attests,
    code,
    compares: () => compares,
    advance: (s: number) => (now += s),
  };
}

const request = { chainId: 84532, address: TARGET, wallet: WALLET, metadata: bundle.metadata, sources: bundle.sources };
const tx = (n: number) => `0x${n.toString(16).padStart(64, "0")}` as Hex;

describe("verifier service lifecycle", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it("402 → pay → verifying → done, attests once, then serves a free cache hit", async () => {
    const r = await t.call("POST", "/v1/verify", request);
    expect(r.status).toBe(402);
    expect(r.body.payment).toMatchObject({ token: USDC, payTo: PAY_TO, amount: "100000", memo: r.body.requestId });
    expect(r.body.sourceHash).toBe(keccak256(toBytes(bundle.metadata)));
    expect(t.compares()).toBe(0); // nothing compiled before payment

    t.pay(r.body.requestId, tx(1));
    const p = await t.call("POST", `/v1/verify/${r.body.requestId}/payment`, { txHash: tx(1) });
    expect(p).toMatchObject({ status: 202, body: { status: "verifying" } });
    await t.service.idle();

    const s = await t.call("GET", `/v1/verify/${r.body.requestId}`);
    expect(s.body).toMatchObject({ status: "done", verdict: "FullMatch", flags: 1 });
    expect(t.attests).toHaveLength(1);
    expect(t.attests[0]).toMatchObject({ address: TARGET, verdict: "FullMatch", flags: 1, codeHash: keccak256(CODE) });
    expect(t.attests[0].uri).toBe(`http://localhost:8701/v1/sources/${r.body.sourceHash}`);

    const again = await t.call("POST", "/v1/verify", request);
    expect(again).toMatchObject({ status: 200, body: { status: "done", cached: true, verdict: "FullMatch" } });
    expect(t.attests).toHaveLength(1);

    const src = await t.call("GET", `/v1/sources/${r.body.sourceHash}`);
    expect(src.body.metadata).toBe(bundle.metadata);
  });

  it("Mismatch is attested without flags", async () => {
    t = setup({ verdict: async () => "Mismatch" });
    const r = await t.call("POST", "/v1/verify", request);
    t.pay(r.body.requestId, tx(1));
    await t.call("POST", `/v1/verify/${r.body.requestId}/payment`, { txHash: tx(1) });
    await t.service.idle();
    expect(t.attests[0]).toMatchObject({ verdict: "Mismatch", flags: 0 });
  });

  it("rejects bad input before asking for money", async () => {
    expect((await t.call("POST", "/v1/verify", { ...request, chainId: 1 })).body.error.code).toBe("unsupported_chain");
    expect((await t.call("POST", "/v1/verify", { ...request, address: "0x12" })).body.error.code).toBe("invalid_request");
    expect((await t.call("POST", "/v1/verify", { ...request, metadata: "{" })).body.error.code).toBe("invalid_request");
    expect((await t.call("POST", "/v1/verify", "not json")).status).toBe(400);
    const tooMany = Array.from({ length: LIMITS.maxSources + 1 }, (_, i) => ({ path: `f${i}`, content: "" }));
    expect((await t.call("POST", "/v1/verify", { ...request, sources: tooMany })).status).toBe(400);

    const noCode = await t.call("POST", "/v1/verify", { ...request, address: "0x00000000000000000000000000000000000000aa" });
    expect(noCode).toMatchObject({ status: 422, body: { error: { code: "no_code" } } });

    const missing = await t.call("POST", "/v1/verify", { ...request, sources: bundle.sources.slice(1) });
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe("missing_sources");
    expect(missing.body.error.missing).toContain("contracts/demo/DemoEscrow.sol");

    const tampered = bundle.sources.map((s: { path: string; content: string }, i: number) =>
      i === 0 ? { ...s, content: s.content + "\n// edited" } : s,
    );
    expect((await t.call("POST", "/v1/verify", { ...request, sources: tampered })).body.error.code).toBe("missing_sources");

    const badCompiler = JSON.stringify({ ...JSON.parse(bundle.metadata), compiler: { version: "latest" } });
    expect((await t.call("POST", "/v1/verify", { ...request, metadata: badCompiler })).body.error.code).toBe(
      "unknown_compiler",
    );
    expect(t.compares()).toBe(0);
  });

  it("payment: pending, invalid, reused, expired", async () => {
    const a = await t.call("POST", "/v1/verify", request);
    const b = await t.call("POST", "/v1/verify", request);
    const idA = a.body.requestId as Hex;
    const idB = b.body.requestId as Hex;

    expect((await t.call("POST", `/v1/verify/${idA}/payment`, { txHash: tx(9) })).status).toBe(409);

    t.pay(idB, tx(2)); // pays B's memo, submitted for A
    const wrongMemo = await t.call("POST", `/v1/verify/${idA}/payment`, { txHash: tx(2) });
    expect(wrongMemo).toMatchObject({ status: 402, body: { error: { code: "payment_invalid", check: "payment_event_missing" } } });

    t.pay(idA, tx(3), [paymentLog({ memo: idA })]); // fake event, no USDC transfer
    expect((await t.call("POST", `/v1/verify/${idA}/payment`, { txHash: tx(3) })).body.error.check).toBe(
      "usdc_transfer_missing",
    );

    t.pay(idA, tx(4));
    expect((await t.call("POST", `/v1/verify/${idA}/payment`, { txHash: tx(4) })).status).toBe(202);
    await t.service.idle();

    // the same tx cannot pay for B as well (its memo is A's, so the memo check catches it first)
    expect((await t.call("POST", `/v1/verify/${idB}/payment`, { txHash: tx(4) })).status).toBe(402);

    // B expires
    t.advance(15 * 60 + 5 * 60 + 1);
    t.pay(idB, tx(5));
    expect((await t.call("POST", `/v1/verify/${idB}/payment`, { txHash: tx(5) })).status).toBe(410);
    expect((await t.call("GET", `/v1/verify/${idB}`)).body.status).toBe("expired");
    expect((await t.call("GET", `/v1/verify/0x${"00".repeat(32)}`)).status).toBe(404);
  });

  it("a tx that already paid one request is refused for another", async () => {
    const a = await t.call("POST", "/v1/verify", request);
    const b = await t.call("POST", "/v1/verify", request);
    // one receipt carrying both memos
    t.pay(a.body.requestId, tx(7), [
      paymentLog({ memo: a.body.requestId }),
      paymentLog({ memo: b.body.requestId }),
      transferLog(),
    ]);
    expect((await t.call("POST", `/v1/verify/${a.body.requestId}/payment`, { txHash: tx(7) })).status).toBe(202);
    const reuse = await t.call("POST", `/v1/verify/${b.body.requestId}/payment`, { txHash: tx(7) });
    expect(reuse).toMatchObject({ status: 402, body: { error: { check: "tx_reused" } } });
  });

  it("fails without attesting when the code changed or the comparison is unavailable", async () => {
    const r = await t.call("POST", "/v1/verify", request);
    t.code.set(TARGET.toLowerCase(), "0x6000");
    t.pay(r.body.requestId, tx(1));
    await t.call("POST", `/v1/verify/${r.body.requestId}/payment`, { txHash: tx(1) });
    await t.service.idle();
    expect((await t.call("GET", `/v1/verify/${r.body.requestId}`)).body).toMatchObject({
      status: "failed",
      error: { code: "code_changed" },
    });

    let tries = 0;
    const u = setup({
      verdict: async () => {
        tries++;
        throw new VerifierUnavailable("cannot_fetch_bytecode");
      },
    });
    const r2 = await u.call("POST", "/v1/verify", request);
    u.pay(r2.body.requestId, tx(1));
    await u.call("POST", `/v1/verify/${r2.body.requestId}/payment`, { txHash: tx(1) });
    await u.service.idle();
    expect(tries).toBe(LIMITS.retries);
    expect((await u.call("GET", `/v1/verify/${r2.body.requestId}`)).body.error.code).toBe("verifier_unavailable");
    expect(u.attests).toHaveLength(0);
    expect(t.attests).toHaveLength(0);
  });

  it("health exposes the public verifier address and fee", async () => {
    const h = await t.call("GET", "/v1/health");
    expect(h.body).toMatchObject({ verifierId: "t", chainId: 84532, fee: "100000", payTo: PAY_TO });
  });
});
