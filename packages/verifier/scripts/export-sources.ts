// Builds the "advertised source" bundles the agent sends to verifiers (docs/demo-invoices.md §2):
//   data/sources/DemoEscrow.json  { metadata (exact metadata.json string), sources: [{ path, content }] }
//   data/sources/index.json       { <address>: "DemoEscrow" } for both escrows
// Both DEMO_ESCROW and FAKE_ESCROW advertise DemoEscrow's source. That is the attack: the fake claims honest code.
// Usage: yarn workspace @guardify/verifier export-sources   (after `forge build`)
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const foundry = join(root, "packages/foundry");
const outDir = join(root, "data/sources");

export function bundleFor(contract: string, file = `${contract}.sol`) {
  const artifact = JSON.parse(readFileSync(join(foundry, "out", file, `${contract}.json`), "utf8"));
  const metadata: string = artifact.rawMetadata;
  const paths = Object.keys(JSON.parse(metadata).sources);
  const sources = paths.map(path => ({ path, content: readFileSync(join(foundry, path), "utf8") }));
  return { metadata, sources };
}

const addresses = JSON.parse(readFileSync(join(root, "data/addresses.json"), "utf8"));
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "DemoEscrow.json"), JSON.stringify(bundleFor("DemoEscrow"), null, 2) + "\n");
writeFileSync(
  join(outDir, "index.json"),
  JSON.stringify({ [addresses.demoEscrow]: "DemoEscrow", [addresses.fakeEscrow]: "DemoEscrow" }, null, 2) + "\n",
);
console.log(`wrote ${outDir}/DemoEscrow.json and index.json`);
