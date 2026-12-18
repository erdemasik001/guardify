import { mkdirSync } from "node:fs";
import {
  SolidityMetadataContract,
  SourcifyChain,
  SourcifyLibError,
  setLibSourcifyLoggerLevel,
  Verification,
  type ISolidityCompiler,
  type Metadata,
  type SolidityJsonInput,
} from "@ethereum-sourcify/lib-sourcify";
import { useSolidityCompiler } from "@ethereum-sourcify/compilers";
import type { Verdict } from "./abi.js";

export interface SourceFile {
  path: string;
  content: string;
}

export class LocalSolc implements ISolidityCompiler {
  constructor(private readonly cacheDir: string) {
    mkdirSync(cacheDir, { recursive: true });
  }
  async compile(version: string, input: SolidityJsonInput, forceEmscripten = false) {
    return useSolidityCompiler(this.cacheDir, this.cacheDir, version, input, forceEmscripten, 120_000);
  }
}

/** Thrown when the outcome says nothing about the code (RPC down, compiler missing): retry, never attest. */
export class VerifierUnavailable extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

// docs/verifier-api.md §4 step 3
const MISMATCH_CODES = new Set([
  "no_match",
  "bytecode_length_mismatch",
  "extra_file_input_bug",
  "compiled_bytecode_is_zero",
  "compiler_error", // the submitted source does not compile: "this source doesn't produce this code" is true
]);

export function verdictFromStatus(runtimeMatch: string | null | undefined): Verdict | null {
  if (runtimeMatch === "perfect") return "FullMatch";
  if (runtimeMatch === "partial") return "PartialMatch";
  return null;
}

export function verdictFromError(err: unknown): Verdict {
  const code = err instanceof SourcifyLibError ? err.code : undefined;
  if (code && MISMATCH_CODES.has(code)) return "Mismatch";
  throw new VerifierUnavailable(code ?? (err instanceof Error ? err.message : String(err)));
}

/** Checks the submitted sources against the metadata without fetching anything (never IPFS). */
export function inspectSources(metadata: Metadata, sources: SourceFile[]) {
  const mc = new SolidityMetadataContract(metadata, sources);
  return { missing: Object.keys(mc.missingSources), invalid: Object.keys(mc.invalidSources) };
}

export type Comparator = (args: {
  metadata: Metadata;
  sources: SourceFile[];
  chainId: number;
  rpcUrl: string;
  address: string;
}) => Promise<Verdict>;

/** Recompiles locally with lib-sourcify and compares the runtime bytecode (no creation tx needed). */
export function makeComparator(compilerCacheDir: string): Comparator {
  setLibSourcifyLoggerLevel(1); // lib-sourcify: warnings and errors only
  const solc = new LocalSolc(compilerCacheDir);
  return async ({ metadata, sources, chainId, rpcUrl, address }) => {
    const chain = new SourcifyChain({ name: `chain-${chainId}`, chainId, supported: true, rpcs: [{ rpc: rpcUrl }] });
    try {
      const mc = new SolidityMetadataContract(metadata, sources);
      const compilation = await mc.createCompilation(solc);
      const v = new Verification(compilation, chain, address);
      await v.verify();
      const verdict = verdictFromStatus(v.status.runtimeMatch);
      if (verdict) return verdict;
      return "Mismatch";
    } catch (err) {
      return verdictFromError(err);
    }
  };
}
