import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Hex } from "viem";

export interface Addresses {
  usdc: Hex;
  registry: Hex;
  wallet: Hex;
  demoEscrow: Hex;
  fakeEscrow: Hex;
  owner: Hex;
  agent: Hex;
  dataApi: Hex;
  freelancer: Hex;
  supplier: Hex;
}

export interface AgentConfig {
  chainId: number;
  rpcUrl: string;
  addresses: Addresses;
  verifierUrls: string[];
  invoicesDir: string;
  sourcesDir: string;
  /** link for a tx in the explorer, if the chain has one */
  txUrl?: (hash: string) => string;
}

export const repoRoot = resolve(import.meta.dirname, "../../..");

/** Base Sepolia: public addresses from data/addresses.json, verifier ports from the verifier's config. */
export function baseSepoliaConfig(): AgentConfig {
  const addresses = JSON.parse(readFileSync(join(repoRoot, "data/addresses.json"), "utf8"));
  const verifier = JSON.parse(readFileSync(join(repoRoot, "packages/verifier/config/base-sepolia.json"), "utf8"));
  for (const k of ["dataApi", "freelancer", "supplier"]) {
    if (!addresses[k]) throw new Error(`data/addresses.json has no ${k}`);
  }
  return {
    chainId: 84532,
    rpcUrl: process.env.RPC_URL ?? verifier.rpcUrl,
    addresses,
    verifierUrls: verifier.instances.map((i: { port: number }) => `http://localhost:${i.port}`),
    invoicesDir: join(repoRoot, "data/invoices"),
    sourcesDir: join(repoRoot, "data/sources"),
    txUrl: h => `https://sepolia.basescan.org/tx/${h}`,
  };
}
