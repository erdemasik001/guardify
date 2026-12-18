import { describe, expect, it } from "vitest";
import { SourcifyLibError } from "@ethereum-sourcify/lib-sourcify";
import { VerifierUnavailable, verdictFromError, verdictFromStatus } from "../src/compare.js";

const libError = (code: string) =>
  Object.assign(Object.create(SourcifyLibError.prototype), { code, message: code }) as SourcifyLibError;

describe("verdict mapping (verifier-api §4)", () => {
  it("maps runtime matches", () => {
    expect(verdictFromStatus("perfect")).toBe("FullMatch");
    expect(verdictFromStatus("partial")).toBe("PartialMatch");
    expect(verdictFromStatus(null)).toBeNull();
  });

  it.each(["no_match", "bytecode_length_mismatch", "extra_file_input_bug", "compiled_bytecode_is_zero", "compiler_error"])(
    "%s → Mismatch",
    code => expect(verdictFromError(libError(code))).toBe("Mismatch"),
  );

  it.each(["cannot_fetch_bytecode", "onchain_runtime_bytecode_not_available", "compiler_timeout", "unsupported_compiler_version"])(
    "%s → unavailable (no attestation)",
    code => expect(() => verdictFromError(libError(code))).toThrow(VerifierUnavailable),
  );

  it("treats unknown errors as unavailable", () => {
    expect(() => verdictFromError(new Error("ECONNRESET"))).toThrow(VerifierUnavailable);
  });
});
