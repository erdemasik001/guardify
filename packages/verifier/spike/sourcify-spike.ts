// Phase 0 spike (decision D1): can a local verifier reproduce Sourcify-style matches on Base Sepolia?
// Three runs against the smoke contract deployed on 18 Dec:
//   1. unchanged sources      -> expect FullMatch    (runtimeMatch 'perfect')
//   2. only a comment changed -> expect PartialMatch (runtimeMatch 'partial')
//   3. one line of logic      -> expect Mismatch     (VerificationError thrown)
import { readFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SourcifyChain,
  SolidityCompilation,
  Verification,
  SourcifyLibError,
  SolidityMetadataContract,
  type ISolidityCompiler,
  type SolidityJsonInput,
} from "@ethereum-sourcify/lib-sourcify";
import { useSolidityCompiler } from "@ethereum-sourcify/compilers";

const here = dirname(fileURLToPath(import.meta.url));
const ADDRESS = "0xdb51dAe89CfA39EE7adC2c2193C31b2838b18E92";
const COMPILER = "0.8.39+commit.ce47f2c8";
const TARGET = { path: "contracts/YourContract.sol", name: "YourContract" };

const cacheDir = join(here, ".compilers");
mkdirSync(cacheDir, { recursive: true });

let compileMs = 0;
let compiles = 0;
class LocalSolc implements ISolidityCompiler {
  async compile(version: string, input: SolidityJsonInput, forceEmscripten = false) {
    const t0 = performance.now();
    const out = await useSolidityCompiler(cacheDir, cacheDir, version, input, forceEmscripten, 120_000);
    compileMs += performance.now() - t0;
    compiles += 1;
    return out;
  }
}

const chain = new SourcifyChain({
  name: "Base Sepolia",
  chainId: 84532,
  supported: true,
  rpcs: [{ rpc: "https://sepolia.base.org" }],
});
SourcifyChain.setGlobalRpcTimeout(30_000);

const base: SolidityJsonInput = JSON.parse(readFileSync(join(here, "YourContract.input.json"), "utf8"));

function variant(edit: (src: string) => string): SolidityJsonInput {
  const input = structuredClone(base);
  const src = input.sources[TARGET.path] as { content: string };
  const next = edit(src.content);
  if (next === src.content) throw new Error("variant edit did not change the source");
  src.content = next;
  return input;
}

// Rebuild the exact compiler input from forge's metadata (settings incl. remappings) plus the sources.
async function fromMetadata(): Promise<SolidityCompilation> {
  const foundry = join(here, "../../foundry");
  const artifact = JSON.parse(readFileSync(join(foundry, "out/YourContract.sol/YourContract.json"), "utf8"));
  const metadata = JSON.parse(artifact.rawMetadata);
  const sources = Object.keys(metadata.sources).map(path => ({ path, content: readFileSync(join(foundry, path), "utf8") }));
  const mc = new SolidityMetadataContract(metadata, sources);
  if (Object.keys(mc.missingSources).length || Object.keys(mc.invalidSources).length) throw new Error("sources do not match metadata");
  return mc.createCompilation(new LocalSolc());
}

type Verdict = "FullMatch" | "PartialMatch" | "Mismatch" | "CannotVerify";

async function run(label: string, input: SolidityJsonInput | "metadata"): Promise<void> {
  compileMs = 0;
  compiles = 0;
  const t0 = performance.now();
  let verdict: Verdict;
  let detail = "";
  try {
    const compilation = input === "metadata" ? await fromMetadata() : new SolidityCompilation(new LocalSolc(), COMPILER, input, TARGET);
    const v = new Verification(compilation, chain, ADDRESS);
    await v.verify();
    const { runtimeMatch, creationMatch } = v.status;
    detail = `runtimeMatch=${runtimeMatch} creationMatch=${creationMatch}`;
    verdict = runtimeMatch === "perfect" || creationMatch === "perfect" ? "FullMatch"
      : runtimeMatch === "partial" || creationMatch === "partial" ? "PartialMatch"
      : "Mismatch";
  } catch (err) {
    const code = err instanceof SourcifyLibError ? err.code : String(err);
    detail = `error=${code}`;
    verdict = ["no_match", "bytecode_length_mismatch", "extra_file_input_bug", "compiled_bytecode_is_zero"].includes(code)
      ? "Mismatch"
      : "CannotVerify";
  }
  const total = (performance.now() - t0) / 1000;
  console.log(
    `${label.padEnd(16)} ${verdict.padEnd(13)} ${detail.padEnd(48)} total ${total.toFixed(1)}s, ` +
      `${compiles} compiles ${(compileMs / 1000).toFixed(1)}s`,
  );
}

await run("unchanged", base);
await run("comment-only", variant(s => s.replace("// State Variables", "// State variables (edited comment)")));
await run("logic-changed", variant(s => s.replace('"Not the Owner"', '"Not the 0wner"')));
await run("from-metadata", "metadata");
