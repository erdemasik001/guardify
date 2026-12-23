// Starts the verifier instances described in a config file (default: config/base-sepolia.json).
// Usage: yarn workspace @guardify/verifier start [config.json]
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import type { Hex } from "viem";
import { viemChainPort } from "./chain.js";
import { makeComparator } from "./compare.js";
import { loadKeystoreAccount, readKeystorePassword } from "./keystore.js";
import { createApp } from "./server.js";
import { VerifierService } from "./service.js";
import { Store } from "./store.js";

interface InstanceConfig {
  id: string;
  port: number;
  keystore: string;
}
interface FileConfig {
  chainId: number;
  rpcUrl: string;
  registry: Hex;
  usdc: Hex;
  /** Fee receiver for all instances. Left out: each verifier is paid at its own address. */
  payTo?: Hex;
  fee: string;
  dataDir: string;
  instances: InstanceConfig[];
}

const pkgRoot = resolve(import.meta.dirname, "..");
const configPath = resolve(process.argv[2] ?? join(pkgRoot, "config/base-sepolia.json"));
const cfg: FileConfig = JSON.parse(readFileSync(configPath, "utf8"));
const rpcUrl = process.env.RPC_URL ?? cfg.rpcUrl;
const only = process.env.VERIFIERS?.split(",");

const password = readKeystorePassword();
const compare = makeComparator(join(pkgRoot, ".compilers"));

for (const inst of cfg.instances.filter(i => !only || only.includes(i.id))) {
  const account = await loadKeystoreAccount(inst.keystore, password);
  const publicUrl = `http://localhost:${inst.port}`;
  const log = (msg: string, fields: Record<string, unknown> = {}) =>
    console.log(`[${inst.id}] ${msg} ${JSON.stringify(fields)}`);
  const service = new VerifierService({
    config: {
      verifierId: inst.id,
      address: account.address,
      chainId: cfg.chainId,
      rpcUrl,
      registry: cfg.registry,
      usdc: cfg.usdc,
      payTo: cfg.payTo ?? account.address,
      fee: BigInt(cfg.fee),
      publicUrl,
    },
    store: new Store(resolve(pkgRoot, cfg.dataDir, inst.id)),
    chain: viemChainPort({ rpcUrl, chainId: cfg.chainId, registry: cfg.registry, account }),
    compare,
    log,
  });
  serve({ fetch: createApp(service).fetch, port: inst.port });
  log("listening", { url: publicUrl, address: account.address, chainId: cfg.chainId });
}
