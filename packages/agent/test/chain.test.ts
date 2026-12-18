import { describe, expect, it } from "vitest";
import { encodeErrorResult } from "viem";
import { walletAbi } from "../src/abi.js";
import { decodeRevert, revertData } from "../src/chain.js";

const FAKE = "0xA04D16EF3697845815FFbbEe1B0AE850EBe8F4e6";

describe("revert decoding (D7)", () => {
  it("decodes wallet custom errors", () => {
    const data = encodeErrorResult({ abi: walletAbi, errorName: "TargetNotAllowed", args: [FAKE, 6] });
    expect(decodeRevert(data)).toEqual({ name: "TargetNotAllowed", args: [FAKE, 6] });
    const na = encodeErrorResult({ abi: walletAbi, errorName: "NotAgent", args: [FAKE] });
    expect(decodeRevert(na).name).toBe("NotAgent");
  });

  it("finds revert data deep in a viem error chain", () => {
    const data = encodeErrorResult({ abi: walletAbi, errorName: "ZeroAmount" });
    expect(revertData({ cause: { cause: { data } } })).toBe(data);
  });

  it("handles empty and unknown data", () => {
    expect(decodeRevert(undefined).name).toBe("Reverted");
    expect(decodeRevert("0xdeadbeef").name).toBe("UnknownError");
  });
});

describe("AgentChain.send", () => {
  it("sends one transaction at a time, even when called in parallel", async () => {
    const { AgentChain } = await import("../src/chain.js");
    const { privateKeyToAccount, generatePrivateKey } = await import("viem/accounts");
    const chain = new AgentChain(31337, "http://unused", privateKeyToAccount(generatePrivateKey()));
    let running = 0;
    let maxRunning = 0;
    const order: number[] = [];
    (chain as any).sendNow = async (_to: string, data: string) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise(r => setTimeout(r, 5));
      order.push(Number(data));
      running--;
      if (data === "0x2") throw new Error("boom");
      return { status: "success" };
    };
    const results = await Promise.allSettled(["0x1", "0x2", "0x3"].map(d => chain.send("0x0000000000000000000000000000000000000001", d as `0x${string}`)));
    expect(maxRunning).toBe(1);
    expect(order).toEqual([1, 2, 3]);
    expect(results.map(r => r.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });
});

describe("getLogs windows", () => {
  it("splits a range into inclusive windows of at most 200 blocks", async () => {
    const { blockWindows } = await import("../src/chain.js");
    expect(blockWindows(1000n, 1399n)).toEqual([[1000n, 1199n], [1200n, 1399n]]);
    expect(blockWindows(1000n, 1400n)).toEqual([[1000n, 1199n], [1200n, 1399n], [1400n, 1400n]]);
    expect(blockWindows(5n, 5n)).toEqual([[5n, 5n]]);
    expect(blockWindows(10n, 9n)).toEqual([]);
    for (const [f, t] of blockWindows(0n, 1800n)) expect(t - f).toBeLessThan(200n);
  });
});
