import { describe, expect, it } from "vitest";
import { stringToHex, keccak256, toBytes } from "viem";
import { checkAddress, formatUsdc, InputError, memoOf, parseUsdc } from "../src/units.js";

describe("USDC amounts", () => {
  it.each([
    ["0.01", 10_000n],
    ["5", 5_000_000n],
    ["50", 50_000_000n],
    ["0.000001", 1n],
    ["12.5", 12_500_000n],
  ])("%s → %s", (s, v) => {
    expect(parseUsdc(s)).toBe(v);
    expect(parseUsdc(formatUsdc(v))).toBe(v);
  });

  it.each(["0.0000001", "-1", "1e3", "", " 5", "5.", ".5", "0", "0.000000", "1,5"])("rejects %j", s => {
    expect(() => parseUsdc(s)).toThrow(InputError);
  });

  it("formats without trailing zeros", () => {
    expect(formatUsdc(5_610_000n)).toBe("5.61");
    expect(formatUsdc(20_000_000n)).toBe("20");
  });
});

describe("addresses and memos", () => {
  it("accepts any-case hex addresses and rejects others", () => {
    expect(checkAddress("0xb7a6f83be758725dc59771b4dcdff5f2de089214")).toBeTruthy();
    for (const bad of ["0x12", "b7a6f83be758725dc59771b4dcdff5f2de089214", "0xZZa6f83be758725dc59771b4dcdff5f2de089214", "vitalik.eth"]) {
      expect(() => checkAddress(bad)).toThrow(InputError);
    }
  });

  it("memo: short references are right-padded bytes, long ones hashed", () => {
    expect(memoOf("INV-002")).toBe(stringToHex("INV-002", { size: 32 }));
    const long = "x".repeat(32);
    expect(memoOf(long)).toBe(keccak256(toBytes(long)));
    expect(() => memoOf("")).toThrow(InputError);
  });
});
