import { hexToBytes, type Hex } from "viem";
import { FLAG_DELEGATECALL } from "./abi.js";

const DELEGATECALL = 0xf4;
const PUSH1 = 0x60;
const PUSH32 = 0x7f;

/**
 * Strips the CBOR metadata tail that solc appends to runtime code. The last two bytes hold its length.
 * If the length does not fit, the code is returned unchanged.
 */
export function stripAuxdata(code: Uint8Array): Uint8Array {
  if (code.length < 2) return code;
  const len = (code[code.length - 2] << 8) | code[code.length - 1];
  if (len + 2 > code.length) return code;
  return code.subarray(0, code.length - len - 2);
}

/**
 * Linear sweep over the runtime opcodes, skipping PUSH1–PUSH32 data. Detects the presence (not reachability) of
 * DELEGATECALL. A false positive only makes wallets deny the code, which is the safe side (D4).
 */
export function hasDelegatecall(runtime: Hex): boolean {
  const code = stripAuxdata(hexToBytes(runtime));
  for (let i = 0; i < code.length; i++) {
    const op = code[i];
    if (op === DELEGATECALL) return true;
    if (op >= PUSH1 && op <= PUSH32) i += op - PUSH1 + 1;
  }
  return false;
}

export function flagsFor(runtime: Hex): number {
  return hasDelegatecall(runtime) ? FLAG_DELEGATECALL : 0;
}
