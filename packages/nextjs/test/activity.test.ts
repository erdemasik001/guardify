import fixture from "./fixtures/phase3-live.json";
import { type Hex, encodeErrorResult, stringToHex } from "viem";
import { describe, expect, it, vi } from "vitest";
import {
  type FailedTx,
  type RawLog,
  buildContracts,
  buildRows,
  calledTargets,
  decodeLogs,
  decodeRevert,
  explainError,
  lastAgentSet,
  memoText,
  queuedPayments,
} from "~~/utils/guardify/activity";
import { walletAbi } from "~~/utils/guardify/config";

// The fixture is the Phase 3 run, so pin that run's addresses: ResetDemo changes the real file.
vi.mock("../../../data/addresses.json", async importOriginal => {
  const { default: current } = await importOriginal<{ default: Record<string, unknown> }>();
  return {
    default: {
      ...current,
      demoEscrow: "0xA7Dcf88414587B019DD1E3b66f6F75DEcC9A7390",
      fakeEscrow: "0x586dC7e44737C5f7C9213daB0f141cc72fc8AB56",
      resetBlock: 73487670,
    },
  };
});

// Real data from the Phase 3 live run on Base Sepolia (docs/evidence.md, blocks 73487670–73488400):
// the wallet's and the registry's logs, and the failed wallet txs with revert data from replaying them.
const logs: RawLog[] = fixture.logs.map(l => ({
  ...l,
  address: l.address as Hex,
  topics: l.topics as Hex[],
  data: l.data as Hex,
  txHash: l.txHash as Hex,
  blockNumber: BigInt(l.blockNumber),
}));
const failed: FailedTx[] = fixture.failed.map(f => ({
  hash: f.hash as Hex,
  from: f.from as Hex,
  input: f.input as Hex,
  blockNumber: BigInt(f.blockNumber),
  timestamp: f.timestamp,
  revertData: f.revertData as Hex | undefined,
}));

const DEMO = "0xA7Dcf88414587B019DD1E3b66f6F75DEcC9A7390";
const FAKE = "0x586dC7e44737C5f7C9213daB0f141cc72fc8AB56";

describe("activity from the Phase 3 live run", () => {
  const events = decodeLogs(logs);
  const rows = buildRows(events, failed);

  it("decodes every log of the wallet and the registry", () => {
    expect(events).toHaveLength(logs.length);
  });

  it("shows the five scenes as rows", () => {
    const titles = rows.map(r => `${r.tone} ${r.title}`);
    expect(titles).toContain("ok 0.01 USDC → data API");
    expect(titles).toContain("ok 5 USDC → DemoEscrow");
    expect(titles).toContain("wait 50 USDC → supplier");
    expect(titles).toContain("ok 50 USDC → supplier");
    expect(titles).toContain("blocked Blocked: deposit 5 USDC into FakeEscrow");
    expect(titles).toContain("blocked Blocked: pay 5 USDC → FakeEscrow");
    expect(titles).toContain("blocked Blocked: pay 0.01 USDC → data API");
    expect(titles).toContain("blocked Agent revoked");
    expect(titles).toContain("info Agent set");
    const fees = rows.filter(r => r.tone === "fee");
    expect(fees).toHaveLength(1);
    expect(fees[0].title).toBe("0.6 USDC in verification fees");
    expect(fees[0].detail).toBe("6 payments to verifiers");
  });

  it("explains each block in plain words", () => {
    const blocked = rows.filter(r => r.title.startsWith("Blocked"));
    expect(blocked).toHaveLength(3);
    const fake = blocked.filter(r => r.title.includes("FakeEscrow"));
    for (const r of fake)
      expect(r.detail).toContain("FakeEscrow blocked: not verified by enough verifiers (BelowQuorum)");
    expect(blocked.find(r => r.title.includes("data API"))?.detail).toContain(
      "the agent's access was revoked (NotAgent)",
    );
  });

  it("merges a contract call with its payment, and an approval with the payment it releases", () => {
    const deposit = rows.filter(r => r.title === "5 USDC → DemoEscrow");
    expect(deposit).toHaveLength(1);
    expect(deposit[0].detail).toContain("contract call");
    const approved = rows.find(r => r.title === "50 USDC → supplier" && r.tone === "ok");
    expect(approved?.detail).toContain("approved by the owner (#1)");
    expect(approved?.detail).toContain("not counted against the cap");
  });

  it("shows memos as text", () => {
    expect(rows.find(r => r.title === "0.01 USDC → data API" && r.tone === "ok")?.detail).toContain("memo req-17");
    expect(rows.find(r => r.tone === "wait")?.detail).toContain("memo INV-004");
  });

  it("orders rows newest first", () => {
    const blocks = rows.map(r => BigInt(r.block));
    for (let i = 1; i < blocks.length; i++) expect(blocks[i - 1] >= blocks[i]).toBe(true);
    expect(rows[0].title).toBe("Agent set");
  });

  it("collects verifier verdicts per contract", () => {
    const contracts = buildContracts(events);
    const demo = contracts.find(c => c.subject.toLowerCase() === DEMO.toLowerCase());
    const fake = contracts.find(c => c.subject.toLowerCase() === FAKE.toLowerCase());
    expect(demo?.label).toBe("DemoEscrow");
    expect(demo?.verdicts.map(v => v.verdict)).toEqual(["FullMatch", "FullMatch", "FullMatch"]);
    expect(fake?.verdicts.map(v => v.verdict)).toEqual(["Mismatch", "Mismatch", "Mismatch"]);
  });

  it("lists the contracts the wallet was asked to call, blocked ones included", () => {
    const targets = calledTargets(events, failed).map(t => t.toLowerCase());
    expect(targets).toContain(DEMO.toLowerCase());
    expect(targets).toContain(FAKE.toLowerCase());
  });

  it("finds the queued payment and the last agent set", () => {
    expect(queuedPayments(events)).toEqual([expect.objectContaining({ id: "1", amount: "50", memo: "INV-004" })]);
    expect(lastAgentSet(events)).toEqual({ agent: "0x8B60C18B2193B79655A5f7f1Df459F829c6909DC", expiry: "1799107200" });
  });
});

describe("helpers", () => {
  it("decodes wallet errors and leaves unknown data readable", () => {
    const data = encodeErrorResult({
      abi: walletAbi,
      errorName: "CapExceeded",
      args: [FAKE, 19_000_000n, 5_000_000n, 20_000_000n],
    });
    const err = decodeRevert(data);
    expect(err.name).toBe("CapExceeded");
    expect(explainError(err.name, err.args)).toBe("daily cap reached: 19 spent + 5 > 20 USDC (CapExceeded)");
    expect(decodeRevert("0xdeadbeef").name).toBe("unknown error 0xdeadbeef");
    expect(decodeRevert(undefined).name).toBe("reverted without a reason");
  });

  it("reads memos as text, or shortens a hash", () => {
    expect(memoText(stringToHex("INV-002", { size: 32 }))).toBe("INV-002");
    expect(memoText(`0x${"00".repeat(32)}`)).toBe("");
    expect(memoText(`0x${"ab".repeat(32)}`)).toBe("0xabababab…");
  });
});
