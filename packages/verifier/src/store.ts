import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Hex } from "viem";
import type { Verdict } from "./abi.js";
import type { SourceFile } from "./compare.js";

export type RequestStatus = "awaiting_payment" | "verifying" | "done" | "failed" | "expired";

export interface VerifyRequest {
  requestId: Hex;
  chainId: number;
  address: Hex;
  wallet: Hex;
  codeHash: Hex;
  sourceHash: Hex;
  expiresAt: number; // unix seconds
  status: RequestStatus;
  paymentTx?: Hex;
  verdict?: Verdict;
  flags?: number;
  attestTx?: Hex;
  uri?: string;
  durationMs?: number;
  error?: { code: string; message: string };
}

export interface CachedResult {
  verdict: Verdict;
  flags: number;
  attestTx: Hex;
  uri: string;
  requestId: Hex;
}

export interface SourceBundle {
  metadata: string;
  sources: SourceFile[];
}

interface State {
  requests: Record<string, VerifyRequest>;
  bodies: Record<string, SourceBundle>; // pending request bodies, by requestId
  results: Record<string, CachedResult>; // by `${codeHash}:${sourceHash}`
  sources: Record<string, SourceBundle>; // attested sources, by sourceHash
  usedTxs: Record<string, Hex>; // payment txHash → requestId
}

const empty = (): State => ({ requests: {}, bodies: {}, results: {}, sources: {}, usedTxs: {} });

/** Small JSON-file store, one per verifier instance. Writes are atomic (temp file + rename). */
export class Store {
  private state: State;
  private readonly file?: string;

  constructor(dir?: string) {
    if (dir) {
      mkdirSync(dir, { recursive: true });
      this.file = join(dir, "state.json");
      this.state = existsSync(this.file) ? { ...empty(), ...JSON.parse(readFileSync(this.file, "utf8")) } : empty();
    } else {
      this.state = empty(); // in-memory (tests)
    }
  }

  private save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state));
    renameSync(tmp, this.file);
  }

  getRequest(id: string) {
    return this.state.requests[id.toLowerCase()];
  }
  putRequest(r: VerifyRequest, body?: SourceBundle) {
    this.state.requests[r.requestId.toLowerCase()] = r;
    if (body) this.state.bodies[r.requestId.toLowerCase()] = body;
    this.save();
  }
  getBody(id: string) {
    return this.state.bodies[id.toLowerCase()];
  }
  dropBody(id: string) {
    delete this.state.bodies[id.toLowerCase()];
    this.save();
  }

  getResult(codeHash: string, sourceHash: string) {
    return this.state.results[`${codeHash}:${sourceHash}`.toLowerCase()];
  }
  putResult(codeHash: string, sourceHash: string, r: CachedResult, bundle: SourceBundle) {
    this.state.results[`${codeHash}:${sourceHash}`.toLowerCase()] = r;
    this.state.sources[sourceHash.toLowerCase()] = bundle;
    this.save();
  }
  getSources(sourceHash: string) {
    return this.state.sources[sourceHash.toLowerCase()];
  }

  /** Records the tx as used; returns the request it already paid for, if any. */
  claimTx(txHash: Hex, requestId: Hex): Hex | undefined {
    const key = txHash.toLowerCase();
    const prev = this.state.usedTxs[key];
    if (prev && prev.toLowerCase() !== requestId.toLowerCase()) return prev;
    this.state.usedTxs[key] = requestId;
    this.save();
    return undefined;
  }
}
