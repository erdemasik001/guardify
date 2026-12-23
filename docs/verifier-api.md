# Guardify — Verifier service HTTP API (F3)

> Written 2026-12-09 as a spec. Built on 18 Dec in `packages/verifier/` (Phase 2); differences are listed in §9.
> Based on `architecture.md` §4.1 (registry rules R1–R4) and §4.4 (verifier service), and the lib-sourcify spike (D1, `architecture.md` §8).
> This is a **402-style** API: payment-required responses with a single-use request id used as the memo. Full x402 (EIP-3009 signatures) is stretch work.

## 1. Deployment model

- Three instances, one key each, all on Erdem's machine (ports 8701, 8702, 8703; decided 2026-12-09, no tunnel needed). Each is configured independently, with its own keystore, cache directory and port.
- Each instance **recompiles locally** and never asks another verifier or sourcify.dev for a result.
- The signing key is loaded at startup from the instance's encrypted Foundry keystore (`guardify-verifierN`), with the password from Keychain or a prompt. It is never logged or returned by any endpoint.
- Config: `packages/verifier/config/base-sepolia.json` (public values only, committed). One process starts all three instances (`yarn workspace @guardify/verifier start`); `RPC_URL` and `VERIFIERS=v1,v2` can override from the environment.

| Field | Value | Notes |
|---|---|---|
| `chainId` | `84532` | requests for other chains are rejected |
| `rpcUrl` | `https://sepolia.base.org` | lib-sourcify chain config uses `rpcs: [{ rpc }]` |
| `registry` | `VerificationRegistry` address | |
| `usdc` | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | fee token |
| `payTo` | optional, left out | fee receiver for all instances. Left out, each verifier is paid at its own address (since 2026-12-23). Before that all three used the owner EOA, until MetaMask turned it into an EIP-7702 smart account and the wallet refused to pay it (T12) |
| `fee` | `100000` | 0.10 USDC in base units (6 decimals); below the 10 USDC approval threshold |
| `instances[]` | `{ id, port, keystore }` | `v1`/`v2`/`v3` on 8701–8703 with `guardify-verifier1..3` |
| `dataDir` | `.data/base-sepolia` | per-instance JSON store (gitignored) |

`publicUrl` (used to build the on-chain `uri`) is `http://localhost:<port>`.

## 2. Request flow

```text
Agent                         Verifier                         Chain
  │ POST /v1/verify ───────────►│ validate input, read code     │
  │                             │ cache hit? → 200 done (free)  │
  │◄──────────── 402 {requestId, fee, payTo, memo, expiresAt}   │
  │ wallet.pay(USDC, payTo, fee, memo=requestId) ─────────────►│
  │ POST /v1/verify/{id}/payment {txHash} ─►│ check receipt ───►│
  │◄──────────────── 202 {status: verifying}│ compile + compare │
  │                             │ attest(...) ─────────────────►│
  │ GET /v1/verify/{id} (poll) ►│                               │
  │◄──────────── 200 {status: done, verdict, attestTx}          │
```

The agent reports the payment tx hash itself (`POST …/payment`). The verifier then reads one receipt instead of scanning logs, which keeps the check simple and deterministic.

## 3. Endpoints

### `POST /v1/verify`

Request (max 2 MB, max 50 source files):

```json
{
  "chainId": 84532,
  "address": "0x…",
  "wallet": "0x…",
  "metadata": "{\"compiler\":{\"version\":\"0.8.…\"},…}",
  "sources": [{ "path": "contracts/demo/DemoEscrow.sol", "content": "// SPDX…" }]
}
```

- `wallet`: the AgentWallet that will pay. Its `PaymentExecuted` event carries the memo.
- `metadata`: the Solidity `metadata.json`, **as a string**. `sourceHash = keccak256(bytes(metadata))` (registry field, §4.1).
- `sources`: matched to the metadata by content hash, so paths don't matter (lib-sourcify behaviour).

Cheap checks before asking for money (no compilation):

| Check | Failure |
|---|---|
| `chainId == CHAIN_ID` | 400 `unsupported_chain` |
| valid addresses, metadata parses as JSON, sizes within limits | 400 `invalid_request` |
| `eth_getCode(address)` is not empty | 422 `no_code` |
| `missingSources` and `invalidSources` are empty (**never** fetch from IPFS) | 422 `missing_sources`, with the list of missing paths |
| compiler version is a known solc release | 422 `unknown_compiler` |

Then `codeHash = keccak256(code)`:
- **Cache hit** (this instance already attested `(codeHash, sourceHash)`): `200` with the stored result. No fee.
- **Otherwise:** `402`:

```json
{
  "requestId": "0x5f1c…(32 bytes)",
  "payment": {
    "chainId": 84532,
    "token": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    "amount": "100000",
    "payTo": "0x…",
    "memo": "0x5f1c…",
    "expiresAt": "2026-12-21T10:15:00Z"
  },
  "codeHash": "0x…",
  "sourceHash": "0x…"
}
```

- `requestId` is 32 random bytes, so it fits the `bytes32 memo` as is.
- It is bound to `(chainId, address, codeHash, sourceHash, wallet)` and is valid for **15 minutes**. The request body is stored with it, so nothing has to be sent again.

### `POST /v1/verify/{requestId}/payment`

Body: `{ "txHash": "0x…" }`. The service reads the receipt and requires **all** of:

1. `status == 1`;
2. a `PaymentExecuted` log **emitted by `wallet`**, with `memo == requestId`, `token == USDC`, `to == PAY_TO`, `amount ≥ FEE`;
3. a USDC `Transfer(wallet → PAY_TO, value ≥ FEE)` log **emitted by the USDC contract** in the same tx;
4. block timestamp ≤ `expiresAt` + 5 min grace;
5. this `txHash` has not paid for another request (stored).

Rule 3 is the real proof of payment: a fake contract can emit a fake `PaymentExecuted`, but not a USDC `Transfer`.

| Result | Response |
|---|---|
| all checks pass | `202 {status: "verifying"}`; the job is queued |
| tx not mined yet | `409 payment_pending` (retry in a few seconds) |
| any check fails | `402 payment_invalid` with the failed check's name |
| request expired | `410 request_expired` |

### `GET /v1/verify/{requestId}`

```json
{
  "requestId": "0x…",
  "status": "done",
  "verdict": "FullMatch",
  "flags": 0,
  "codeHash": "0x…",
  "sourceHash": "0x…",
  "attestTx": "0x…",
  "uri": "http://localhost:8701/v1/sources/0x…",
  "durationMs": 41250
}
```

`status`: `awaiting_payment` → `verifying` → `done` | `failed` | `expired`. On `failed`, an `error: {code, message}` is included and nothing was attested.

### `GET /v1/sources/{sourceHash}`

Returns the stored `{ metadata, sources }` for an attested source. This is the `uri` written on-chain, so the agent, the owner and other verifiers can read the exact code that matched (partial mitigation for T10).

### `GET /v1/health`

`{ verifierId, address, chainId, registry, fee, payTo, queueLength, compilerVersionsCached }`. The `address` is public: owners need it for `setVerifiers`.

## 4. Verification job

1. Build `SolidityMetadataContract(metadata, sources)` → `createCompilation(compiler)`. Missing sources were already rejected, so no IPFS fetch happens.
2. `new Verification(compilation, chain, address)` → `verify()`. Runtime match only, with no `creatorTxHash`, because the firewall checks runtime code.
3. Map the outcome (lib-sourcify verification status and error codes):

| lib-sourcify | Verdict | Attest? |
|---|---|---|
| `runtimeMatch === 'perfect'` | FullMatch | yes |
| `runtimeMatch === 'partial'` | PartialMatch | yes |
| throws `no_match`, `bytecode_length_mismatch`, `extra_file_input_bug`, `compiled_bytecode_is_zero` | Mismatch | yes (event only, R2) |
| throws `CompilationError` (the submitted source doesn't compile) | Mismatch | yes: the statement "this source doesn't produce this code" is true |
| throws `cannot_fetch_bytecode`, `onchain_*_not_available`, RPC or compiler-download errors | none | no: retry 3× with backoff, then `failed` / `verifier_unavailable` |

4. **Flags** (matches only): strip the CBOR tail with `splitAuxdata`, then sweep the runtime opcodes, skipping PUSH1–PUSH32 data. If `0xf4` appears, set `FLAG_DELEGATECALL`. A linear sweep detects *presence*, not reachability. False positives only cause denials, which is the safe side (D4).
5. **Attest:** `registry.attest(codeHash, address, sourceHash, verdict, flags, uri)` from the instance's key.
   - Transactions are sent one at a time per instance (nonce safety).
   - If `address.codehash` changed since the request, R1 makes the tx revert → `failed` / `code_changed`.
6. Store the result under `(codeHash, sourceHash)` for cache hits.

**Limits:** one compile at a time per instance (CPU), compile timeout 120 s, queue length 20 (else `503 busy`). Measure the real compile time in the Phase 0 spike: it drives the live demo timing.

## 5. Errors

Every error body is `{ "error": { "code": "…", "message": "…" } }`.

| HTTP | Code | When |
|---|---|---|
| 400 | `invalid_request`, `unsupported_chain` | input validation |
| 402 | `payment_invalid` | payment checks (§3) |
| 404 | `not_found` | unknown requestId or sourceHash |
| 409 | `payment_pending` | tx not mined yet |
| 410 | `request_expired` | after 15 min with no valid payment |
| 422 | `no_code`, `missing_sources`, `unknown_compiler` | can't be verified as submitted |
| 503 | `busy`, `verifier_unavailable` | queue full; RPC or compiler unavailable after retries |
| 500 | `internal` | anything else (logged without request bodies or keys) |

**Fees after a `failed` job** are not refunded in the MVP (testnet; all fee receivers are team EOAs). Refunds are a roadmap item.

## 6. How the agent uses it (`request_verification` tool)

1. `POST /v1/verify` to all trusted verifiers in parallel.
2. For each `402`: `wallet.pay(USDC, payTo, amount, memo = requestId)`. This is an EOA payee under the threshold, so it executes immediately and counts against the cap (demo: 3 × 0.10 USDC).
3. `POST …/payment` with the tx hash; poll `GET /v1/verify/{id}` every 3 s, for at most 3 min.
4. Return the verdicts to the LLM. Then call `check_contract`: the **on-chain** `isAllowed` decides, not the HTTP answers.

## 7. Security notes

- Nothing is compiled before payment, so unpaid requests can't burn CPU (DoS).
- Request bodies are untrusted: no IPFS or URL fetches, no file paths touched on disk, size limits enforced.
- The service only writes `Attested` records. Whether a wallet counts this verifier is the wallet owner's choice (T6).
- Logs record requestId, codeHash, verdict and timings, never keys, passwords or full request bodies.

## 8. Tests (Phase 2)

| Test | Expected |
|---|---|
| `DemoEscrow` with its real metadata + sources | FullMatch, attested |
| same, one comment changed | PartialMatch |
| `FakeEscrow` address with `DemoEscrow`'s sources | Mismatch, event only |
| an OZ `ERC1967Proxy` | match with `FLAG_DELEGATECALL` |
| payment: wrong memo / wrong payTo / fee too low / tx reused / expired | `payment_invalid` or `request_expired` |
| fake `PaymentExecuted` without a USDC `Transfer` | `payment_invalid` |
| same request twice after success | second call is a free cache hit |
| missing source file | 422 before any 402 |

## 9. As built (2026-12-18)

| Spec said | Built | Why |
|---|---|---|
| `services/verifier/`, one `.env` per instance | `packages/verifier/` (Yarn workspace), one JSON config, one process for all three instances | Matches the Scaffold-ETH workspace layout; nothing secret in the config |
| keystore password from Keychain or a prompt | Keychain item `guardify-keystore`, or a file named by `GUARDIFY_KEYSTORE_PASSWORD_FILE`; keystores decrypted with ethers `Wallet.fromEncryptedJson`, signing with viem | No interactive prompt when three instances start at once |
| "compiler version is a known solc release" | the version must look like `x.y.z+commit.xxxxxxxx`; an unknown version then fails as `verifier_unavailable` without attesting | Avoids downloading the solc release list on every request |
| storage unspecified | JSON file per instance, atomic writes | Small volume; survives restarts |

Tests (`packages/verifier`):

- `yarn test` (vitest, 36 tests): payment check branches, opcode sweep, verdict mapping, and the full service lifecycle with a stub chain (402, pay, attest, cache hit, bad input, pending/invalid/reused/expired payment, code changed, comparison unavailable).
- `yarn e2e:anvil`: spawns anvil, deploys from `forge build` output and runs three instances over HTTP. Results:
  - missing source file → 422, with no 402 and no fee
  - `DemoEscrow` → FullMatch × 3, then `isAllowed` = Verified
  - `FakeEscrow` with `DemoEscrow`'s sources → Mismatch × 3, still BelowQuorum
  - repeat request → free cache hit
  - comment edited → PartialMatch
  - OZ `ERC1967Proxy` → FullMatch with `FLAG_DELEGATECALL` → `isAllowed` = DelegatingCode

  Each verification takes about 1–9 s.

