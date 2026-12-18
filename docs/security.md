# Security notes

Filled in during Phase 5. Planned content:

- Threat model summary and how each threat (T1–T13 in `architecture.md` §6) is handled.
- Invariants I1–I4 and the fuzz/invariant tests that check them.
- Slither results and how each finding was handled.
- Known limits (`architecture.md` §10).

## Contracts: tests and static analysis (Phase 1, 2026-12-18)

- `forge test`: 95 tests pass. This includes fuzz tests (amounts, window timing, 1–10 verifiers with every k, allowance after any `executeWithToken`) and the handler-based invariants I1–I4 (256 runs × 500 calls).
- The invariant handler counts successful auto payments, queued payments, token calls, plain calls and approvals. This proves the invariants are checked on success paths too, not only on reverts.
- Coverage (`forge coverage --ir-minimum`, excluding tests and scripts): `AgentWallet` 97% lines / 100% branches, `VerificationRegistry` 100%, `DemoEscrow` 100%. The uncovered `AgentWallet` lines are source-map artifacts of `--ir-minimum` (`pause`/`unpause` bodies, a modifier line); their behaviour is tested in `AgentWallet.Access.t.sol`.

### Slither 0.11.6

`slither . --filter-paths "lib/|test/|script/" --exclude-dependencies` in `packages/foundry`: 17 results in 3 detectors, all reviewed. Two other findings (`shadowing-local`, `uninitialized-local`) were fixed in the code.

| Detector | Where | Why it is acceptable |
|---|---|---|
| `weak-prng` | `_recordSpend`: `hourNow % WINDOW_HOURS` | False positive. The modulo picks the ring-buffer slot (D2); nothing random is derived from the timestamp. |
| `calls-loop` | `isAllowed`: `registry.isFlagged` / `registry.matchOf` per verifier | The loop is bounded by `MAX_VERIFIERS = 10`. The calls are `view` calls to the immutable registry set at deployment, which has no admin and cannot be made to revert for a stored record. |
| `timestamp` | window buckets, agent expiry, pending TTL, escrow refund delay | All comparisons work at hour or day granularity (1 h buckets, 7-day TTL, multi-day expiry). A few seconds of validator skew cannot move a spend across a meaningful boundary. |

## Secret handling

- Keys live in encrypted Foundry keystores; API keys stay in the developer's OS keychain or a server-side environment variable.
- `scripts/secret-scan.sh` runs on every commit (via `.husky/pre-commit`): it blocks `.env` files, keystore files and JSON, runs gitleaks on the staged diff, and checks the diff against the developer's real secrets without printing them.
