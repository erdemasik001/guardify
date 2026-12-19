# Security notes

How Guardify handles each threat, how that is tested, and what it doesn't cover. Rule numbers (W, R, D) refer to [`architecture.md`](architecture.md) §4 and §8.

The main assumption: **the agent is untrusted**. Its model can be tricked and its key can be stolen, so every rule is enforced by the `AgentWallet` contract. The agent's prompt and the dashboard are conveniences, not protections.

## Threats

| # | Threat | Handling |
|---|---|---|
| T1 | A tricked agent pays a lookalike contract directly | Blocked: contract payees must pass the firewall (W2) |
| T2 | The agent moves tokens by calling the token contract | Blocked: policy tokens can't be call targets, and asset-moving selectors are refused (W5) |
| T3 | A contract has no published source, or lies about it | Blocked: no quorum means no call (default deny) |
| T4 | Someone pays for false mismatches to block a good contract | No effect: a mismatch never erases a match and is not a veto (R2) |
| T5 | A verified generic proxy vouches for copies that point at a drainer | Blocked by default: code containing `DELEGATECALL` is refused unless the owner allows it (D4) |
| T6 | A verifier lies or is compromised | Reduced: the owner picks the verifiers, k of n must agree, any trusted one can veto. Staking is on the roadmap |
| T7 | The agent's key is stolen | Contained: the thief is held by the same cap, threshold, firewall and expiry, and the owner can revoke or pause |
| T8 | Reentrancy through a called contract | Blocked: reentrancy guard, effects before interactions, allowance reset to 0 |
| T9 | The agent floods the approval queue | Bounded: at most 20 open items, each expiring after 7 days |
| T10 | A malicious contract publishes its real source | **Known limit**: it verifies. Its code is public, and a trusted verifier can veto it |
| T11 | Code is swapped at a verified address | Blocked: the check uses the code hash at call time, not the address |
| T12 | EIP-7702 smart-account EOAs | Refused by default, because their code never reaches quorum. The owner can allow one manually |
| T13 | The owner's key is stolen | **Out of scope**: the owner is the root of trust |

Every threat except T10 and T13 maps to tests in [`test-matrix.md`](test-matrix.md) §8. Limits are listed in `architecture.md` §10 and in the README.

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
