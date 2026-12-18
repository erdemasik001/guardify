import { describe, expect, it } from "vitest";
import { flagsFor, hasDelegatecall, stripAuxdata } from "../src/flags.js";

// CBOR tail stand-in: 3 bytes of "metadata" + 2-byte length (0x0003)
const tail = "f4f4f4" + "0003";

describe("delegatecall flag (D4)", () => {
  it("finds a bare DELEGATECALL", () => {
    expect(hasDelegatecall(`0x6000f4${tail}`)).toBe(true);
    expect(flagsFor(`0x6000f4${tail}`)).toBe(1);
  });

  it("ignores 0xf4 inside PUSH data", () => {
    expect(hasDelegatecall(`0x60f4${tail}`)).toBe(false); // PUSH1 0xf4
    expect(hasDelegatecall(`0x7f${"f4".repeat(32)}00${tail}`)).toBe(false); // PUSH32 of 0xf4 bytes, then STOP
  });

  it("ignores 0xf4 inside the CBOR metadata tail", () => {
    expect(hasDelegatecall(`0x600000${tail}`)).toBe(false);
  });

  it("keeps code whose length field does not fit", () => {
    const code = new Uint8Array([0x00, 0xff, 0xff]);
    expect(stripAuxdata(code)).toBe(code);
  });

  it("flags an OZ ERC1967Proxy-like runtime (delegatecall after PUSH data)", () => {
    // PUSH2 0xf4f4, CALLDATASIZE, DELEGATECALL
    expect(hasDelegatecall(`0x61f4f436f4${tail}`)).toBe(true);
  });
});
