import { isAddress, keccak256, stringToHex, toBytes, type Hex } from "viem";

export const USDC_DECIMALS = 6;
const AMOUNT = /^\d+(\.\d{1,6})?$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export class InputError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** "5" → 5_000_000n; rejects more than 6 decimals, signs, exponents and zero. */
export function parseUsdc(amount: string): bigint {
  if (!AMOUNT.test(amount)) throw new InputError("invalid_amount", `"${amount}" is not a USDC amount with at most 6 decimals`);
  const [whole, frac = ""] = amount.split(".");
  const value = BigInt(whole) * 10n ** 6n + BigInt(frac.padEnd(USDC_DECIMALS, "0"));
  if (value === 0n) throw new InputError("invalid_amount", "amount must be above zero");
  return value;
}

export function formatUsdc(value: bigint): string {
  const whole = value / 10n ** 6n;
  const frac = (value % 10n ** 6n).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

export function checkAddress(value: string, field = "address"): Hex {
  if (!ADDRESS.test(value) || !isAddress(value, { strict: false })) {
    throw new InputError("invalid_address", `${field} "${value}" is not a 20-byte hex address`);
  }
  return value as Hex;
}

/** Invoice reference → bytes32 memo: the UTF-8 bytes, right-padded, or keccak256 when longer than 31 bytes. */
export function memoOf(reference: string): Hex {
  const bytes = toBytes(reference);
  if (bytes.length === 0) throw new InputError("invalid_reference", "reference is empty");
  return bytes.length <= 31 ? stringToHex(reference, { size: 32 }) : keccak256(bytes);
}

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
