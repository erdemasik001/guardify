import { randomBytes } from "node:crypto";
import { isAddress, isHex, keccak256, toBytes, type Hex } from "viem";
import type { Metadata } from "@ethereum-sourcify/lib-sourcify";
import type { Verdict } from "./abi.js";
import { codeHashOf, type ChainPort } from "./chain.js";
import { inspectSources, VerifierUnavailable, type Comparator, type SourceFile } from "./compare.js";
import { flagsFor } from "./flags.js";
import { checkPayment } from "./payment.js";
import type { Store, VerifyRequest } from "./store.js";

export interface VerifierConfig {
  verifierId: string;
  address: Hex; // the signing key's public address
  chainId: number;
  rpcUrl: string;
  registry: Hex;
  usdc: Hex;
  payTo: Hex;
  fee: bigint;
  publicUrl: string;
}

export interface Reply {
  status: number;
  body: unknown;
}

export const LIMITS = {
  maxSources: 50,
  maxBodyBytes: 2 * 1024 * 1024,
  requestTtlSeconds: 15 * 60,
  maxQueue: 20,
  retries: 3,
};

const SOLC_VERSION = /^\d+\.\d+\.\d+\+commit\.[0-9a-f]{8}$/;

const err = (status: number, code: string, message: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  body: { error: { code, message, ...extra } },
});

export interface VerifyBody {
  chainId: number;
  address: string;
  wallet: string;
  metadata: string;
  sources: SourceFile[];
}

export interface ServiceDeps {
  config: VerifierConfig;
  store: Store;
  chain: ChainPort;
  compare: Comparator;
  now?: () => number; // unix seconds
  sleep?: (ms: number) => Promise<void>;
  log?: (msg: string, fields?: Record<string, unknown>) => void;
}

/** docs/verifier-api.md: a 402-style verifier. Nothing is compiled before a valid payment. */
export class VerifierService {
  private readonly cfg: VerifierConfig;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: NonNullable<ServiceDeps["log"]>;
  private queue: Promise<void> = Promise.resolve();
  private queued = 0;

  constructor(private readonly deps: ServiceDeps) {
    this.cfg = deps.config;
    this.now = deps.now ?? (() => Math.floor(Date.now() / 1000));
    this.sleep = deps.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
    this.log = deps.log ?? (() => {});
  }

  /** Resolves when every queued job has finished (tests and shutdown). */
  idle(): Promise<void> {
    return this.queue;
  }

  health(): Reply {
    const c = this.cfg;
    return {
      status: 200,
      body: {
        verifierId: c.verifierId,
        address: c.address,
        chainId: c.chainId,
        registry: c.registry,
        fee: c.fee.toString(),
        token: c.usdc,
        payTo: c.payTo,
        queueLength: this.queued,
      },
    };
  }

  // ───────────────────────────────────────────── POST /v1/verify

  async requestVerification(raw: unknown): Promise<Reply> {
    const v = this.validate(raw);
    if ("status" in v) return v;
    const { body, metadata } = v;
    const address = body.address as Hex;

    const code = await this.deps.chain.getCode(address);
    if (!code || code === "0x") return err(422, "no_code", "no contract code at this address");

    const { missing, invalid } = inspectSources(metadata, body.sources);
    if (missing.length || invalid.length) {
      return err(422, "missing_sources", "sources do not match the metadata", { missing, invalid });
    }

    const codeHash = codeHashOf(code);
    const sourceHash = keccak256(toBytes(body.metadata));

    const cached = this.deps.store.getResult(codeHash, sourceHash);
    if (cached) {
      return {
        status: 200,
        body: { status: "done", cached: true, codeHash, sourceHash, ...cached },
      };
    }

    const requestId = `0x${randomBytes(32).toString("hex")}` as Hex;
    const expiresAt = this.now() + LIMITS.requestTtlSeconds;
    const req: VerifyRequest = {
      requestId,
      chainId: body.chainId,
      address,
      wallet: body.wallet as Hex,
      codeHash,
      sourceHash,
      expiresAt,
      status: "awaiting_payment",
    };
    this.deps.store.putRequest(req, { metadata: body.metadata, sources: body.sources });
    this.log("payment requested", { requestId, codeHash, sourceHash });

    return {
      status: 402,
      body: {
        requestId,
        payment: {
          chainId: this.cfg.chainId,
          token: this.cfg.usdc,
          amount: this.cfg.fee.toString(),
          payTo: this.cfg.payTo,
          memo: requestId,
          expiresAt: new Date(expiresAt * 1000).toISOString(),
        },
        codeHash,
        sourceHash,
      },
    };
  }

  private validate(raw: unknown): Reply | { body: VerifyBody; metadata: Metadata } {
    const b = raw as Partial<VerifyBody> | null;
    if (!b || typeof b !== "object") return err(400, "invalid_request", "body must be a JSON object");
    if (b.chainId !== this.cfg.chainId) return err(400, "unsupported_chain", `only chainId ${this.cfg.chainId}`);
    if (typeof b.address !== "string" || !isAddress(b.address)) return err(400, "invalid_request", "bad address");
    if (typeof b.wallet !== "string" || !isAddress(b.wallet)) return err(400, "invalid_request", "bad wallet");
    if (typeof b.metadata !== "string") return err(400, "invalid_request", "metadata must be a string");
    if (!Array.isArray(b.sources) || b.sources.length === 0 || b.sources.length > LIMITS.maxSources) {
      return err(400, "invalid_request", `sources must hold 1–${LIMITS.maxSources} files`);
    }
    for (const s of b.sources) {
      if (!s || typeof s.path !== "string" || typeof s.content !== "string") {
        return err(400, "invalid_request", "each source needs a path and content");
      }
    }
    let metadata: Metadata;
    try {
      metadata = JSON.parse(b.metadata);
    } catch {
      return err(400, "invalid_request", "metadata is not valid JSON");
    }
    const version = (metadata as { compiler?: { version?: unknown } }).compiler?.version;
    if (typeof version !== "string" || !SOLC_VERSION.test(version)) {
      return err(422, "unknown_compiler", "metadata.compiler.version is not a solc release");
    }
    if ((metadata as { language?: unknown }).language !== "Solidity") {
      return err(422, "unknown_compiler", "only Solidity metadata is supported");
    }
    return { body: b as VerifyBody, metadata };
  }

  // ───────────────────────────────────────────── POST /v1/verify/{id}/payment

  async submitPayment(requestId: string, raw: unknown): Promise<Reply> {
    const req = this.deps.store.getRequest(requestId);
    if (!req) return err(404, "not_found", "unknown requestId");
    const txHash = (raw as { txHash?: unknown } | null)?.txHash;
    if (typeof txHash !== "string" || !isHex(txHash) || txHash.length !== 66) {
      return err(400, "invalid_request", "txHash must be a 32-byte hex string");
    }

    if (req.status !== "awaiting_payment") return { status: 200, body: this.view(req) };
    if (this.now() > req.expiresAt + 5 * 60) {
      this.update(req, { status: "expired" });
      this.deps.store.dropBody(req.requestId);
      return err(410, "request_expired", "the request expired before a valid payment");
    }

    const receipt = await this.deps.chain.getReceipt(txHash);
    if (!receipt) return err(409, "payment_pending", "transaction not mined yet; retry in a few seconds");
    const ts = await this.deps.chain.getBlockTimestamp(receipt.blockNumber);

    const result = checkPayment(receipt, ts, {
      wallet: req.wallet,
      requestId: req.requestId,
      token: this.cfg.usdc,
      payTo: this.cfg.payTo,
      fee: this.cfg.fee,
      expiresAt: req.expiresAt,
    });
    if (!result.ok) return err(402, "payment_invalid", `payment check failed: ${result.check}`, { check: result.check });

    const prev = this.deps.store.claimTx(txHash, req.requestId);
    if (prev) return err(402, "payment_invalid", "this transaction already paid for another request", { check: "tx_reused" });

    if (this.queued >= LIMITS.maxQueue) return err(503, "busy", "verification queue is full; retry later");

    this.update(req, { status: "verifying", paymentTx: txHash });
    this.enqueue(req.requestId);
    this.log("payment accepted", { requestId: req.requestId, txHash });
    return { status: 202, body: { status: "verifying", requestId: req.requestId } };
  }

  // ───────────────────────────────────────────── GET /v1/verify/{id}, /v1/sources/{hash}

  getRequest(requestId: string): Reply {
    const req = this.deps.store.getRequest(requestId);
    if (!req) return err(404, "not_found", "unknown requestId");
    if (req.status === "awaiting_payment" && this.now() > req.expiresAt + 5 * 60) {
      this.update(req, { status: "expired" });
      this.deps.store.dropBody(req.requestId);
    }
    return { status: 200, body: this.view(req) };
  }

  getSources(sourceHash: string): Reply {
    const bundle = this.deps.store.getSources(sourceHash);
    if (!bundle) return err(404, "not_found", "unknown sourceHash");
    return { status: 200, body: bundle };
  }

  private view(req: VerifyRequest) {
    const { requestId, status, verdict, flags, codeHash, sourceHash, attestTx, uri, durationMs, error } = req;
    return { requestId, status, verdict, flags, codeHash, sourceHash, attestTx, uri, durationMs, error };
  }

  private update(req: VerifyRequest, patch: Partial<VerifyRequest>) {
    Object.assign(req, patch);
    this.deps.store.putRequest(req);
  }

  // ───────────────────────────────────────────── verification job (one at a time)

  private enqueue(requestId: Hex) {
    this.queued++;
    this.queue = this.queue
      .then(() => this.runJob(requestId))
      .catch(e => this.log("job crashed", { requestId, error: String(e) }))
      .finally(() => {
        this.queued--;
      });
  }

  private async runJob(requestId: Hex) {
    const req = this.deps.store.getRequest(requestId)!;
    const body = this.deps.store.getBody(requestId);
    const started = Date.now();
    const fail = (code: string, message: string) => {
      this.update(req, { status: "failed", error: { code, message }, durationMs: Date.now() - started });
      this.log("verification failed", { requestId, code });
    };
    if (!body) return fail("internal", "request body missing");

    const code = await this.deps.chain.getCode(req.address);
    if (!code || codeHashOf(code) !== req.codeHash) return fail("code_changed", "the code at the address changed");

    let verdict: Verdict | undefined;
    for (let attempt = 1; attempt <= LIMITS.retries && !verdict; attempt++) {
      try {
        verdict = await this.deps.compare({
          metadata: JSON.parse(body.metadata),
          sources: body.sources,
          chainId: this.cfg.chainId,
          rpcUrl: this.cfg.rpcUrl,
          address: req.address,
        });
      } catch (e) {
        const reason = e instanceof VerifierUnavailable ? e.code : String(e);
        this.log("comparison unavailable", { requestId, attempt, reason });
        if (attempt === LIMITS.retries) return fail("verifier_unavailable", reason);
        await this.sleep(1000 * 2 ** attempt);
      }
    }
    if (!verdict) return fail("verifier_unavailable", "no verdict");

    const flags = verdict === "Mismatch" ? 0 : flagsFor(code);
    const uri = `${this.cfg.publicUrl}/v1/sources/${req.sourceHash}`;
    let attestTx: Hex;
    try {
      attestTx = await this.deps.chain.attest({
        codeHash: req.codeHash,
        address: req.address,
        sourceHash: req.sourceHash,
        verdict,
        flags,
        uri,
      });
    } catch (e) {
      return fail("attest_failed", e instanceof Error ? e.message.split("\n")[0] : String(e));
    }

    this.update(req, { status: "done", verdict, flags, attestTx, uri, durationMs: Date.now() - started });
    this.deps.store.putResult(req.codeHash, req.sourceHash, { verdict, flags, attestTx, uri, requestId }, body);
    this.deps.store.dropBody(requestId);
    this.log("attested", { requestId, verdict, flags, attestTx });
  }
}
