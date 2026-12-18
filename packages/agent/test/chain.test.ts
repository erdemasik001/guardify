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
