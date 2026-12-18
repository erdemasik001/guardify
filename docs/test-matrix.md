# Guardify — Phase 1 test matrix (F2)

> Written 2026-12-09 as a spec, not code. Tests are written on 19–20 Dec in `packages/foundry/test/`.
> Every rule (R1–R4, W1–W9), decision (D2–D4) and threat (T1–T13) in `architecture.md` maps to at least one test below. If a test can't be written as specified, update `architecture.md` first, then the test.
> Error names in `code font` that are not in `architecture.md` yet are **proposed**; they are fixed when the contracts are written.

## 0. Files and shared setup

| File | Covers |
|---|---|
| `test/VerificationRegistry.t.sol` | R1–R4 |
| `test/AgentWallet.Access.t.sol` | W1 + the access-control matrix |
| `test/AgentWallet.Firewall.t.sol` | `isAllowed`, D4, T5, T11, T12 |
| `test/AgentWallet.Pay.t.sol` | W2, W3, W4 (`pay`) |
| `test/AgentWallet.Execute.t.sol` | W5, W6, W7, reentrancy |
| `test/AgentWallet.Window.t.sol` | D2 ring buffer (unit + fuzz) |
| `test/AgentWallet.Pending.t.sol` | W4, W8, D3 |
| `test/invariant/WalletInvariants.t.sol` | I1–I4 (handler-based) |
| `test/mocks/` | `MockUSDC` (6 decimals), `FeeOnTransferToken`, `ReentrantTarget`, `GreedyTarget` (pulls more than approved), `Echo` (plain target), `DemoEscrow`, `FakeEscrow` |

Base fixture: owner, agent (expiry = now + 30 days), stranger, 3 verifiers (k = 2), USDC policy cap 20 / threshold 10, wallet funded with 100 USDC. Helper `_verify(target, n)` makes `n` verifiers attest `FullMatch` for `target.codehash`.

## 1. VerificationRegistry (R1–R4)

| ID | Test | Expected |
|---|---|---|
| R1.1 | attest with `codeHash == subject.codehash` | record stored, `Attested` emitted |
| R1.2 | attest with a different codeHash | revert `CodeHashMismatch` |
| R1.3 | attest for an EOA / empty address | revert `CodeHashMismatch` |
| R2.1 | Mismatch after a FullMatch from the **same** verifier | event only; `matchOf` still FullMatch |
| R2.2 | Mismatch from **another** verifier | no change to anyone's record (griefing, T4) |
| R2.3 | FullMatch then PartialMatch, same verifier | replaced by PartialMatch (latest match wins) |
| R2.4 | attest `Verdict.None` | revert |
| R3.1 | Flagged | `isFlagged == true`; existing match kept but vetoed by the wallet |
| R3.2 | Flagged from verifier A doesn't affect verifier B's records | B unchanged |
| R4.1 | `clear` by the verifier | match and flag removed, `Cleared` emitted |
| R4.2 | `clear` by someone else | only the caller's own record is touched (no-op for others) |
| R.ev | event fields | `codeHash`, `verifier`, `subject` indexed; `uri` and `sourceHash` as sent |

## 2. Access control (W1)

Matrix: every function × {owner, agent, expired agent, revoked agent, stranger}, and agent functions × {paused, not paused}.

| ID | Test | Expected |
|---|---|---|
| W1.1 | `pay` / `execute` / `executeWithToken` from stranger or owner | revert `NotAgent` |
| W1.2 | agent at `agentExpiry - 1` | allowed |
| W1.3 | agent at `agentExpiry` exactly | revert `AgentExpired` (rule is `block.timestamp < agentExpiry`) |
| W1.4 | after `revokeAgent` | revert `NotAgent` (demo scene 5) |
| W1.5 | while paused | agent functions revert; `approve`, `reject`, `withdraw`, setters still work (W8) |
| W1.6 | every owner function from agent or stranger | revert `OwnableUnauthorizedAccount` |
| W1.7 | `setAgent(address(0), …)` or expiry in the past | revert |

## 3. Firewall: `isAllowed` (one test per branch of the pseudocode)

| ID | Setup | Expected `(ok, reason)` |
|---|---|---|
| F.1 | `manualAllow[target]` | `(true, ManualAllow)`, even with 0 matches |
| F.2 | EOA / no code | `(false, NoCode)` |
| F.3 | 2 of 3 FullMatch, k = 2 | `(true, Verified)` |
| F.4 | 1 of 3, k = 2 | `(false, BelowQuorum)` |
| F.5 | 2 matches + 1 trusted verifier Flagged | `(false, Flagged)` |
| F.6 | Flagged by an **untrusted** address | ignored → `(true, Verified)` |
| F.7 | matches from untrusted verifiers only | `(false, BelowQuorum)` |
| F.8 | PartialMatch counts like FullMatch | `(true, Verified)` |
| F.9 | one matching verifier sets `FLAG_DELEGATECALL`, `allowDelegatecallCode = false` | `(false, DelegatingCode)` |
| F.10 | same, `allowDelegatecallCode = true` | `(true, Verified)` |
| F.11 | after `setVerifiers` replaces the set | old verifiers no longer count |
| F.12 | `clear` drops a match below k | `(false, BelowQuorum)` |

**Verifier set** (`setVerifiers`): 0 verifiers, > 10, k = 0, k > len, a duplicate address, `address(0)` → all revert. Duplicates matter: one verifier listed twice would count twice.

**F.13** `setAllowDelegatecallCode`: from the owner → flag set, `DelegatecallCodeAllowed` emitted; from anyone else → revert.

## 4. `pay` (W2, W3, W4)

| ID | Test | Expected |
|---|---|---|
| W2.1 | pay to an EOA under threshold | executed, `PaymentExecuted(kind=Auto)` (scene 1) |
| W2.2 | pay to an unverified contract (`FakeEscrow`) | revert `TargetNotAllowed(FakeEscrow, BelowQuorum)` (T1, scene 3 part B) |
| W2.3 | pay to a verified contract | executed |
| W2.4 | pay to the token contract itself (USDC) | revert: the token has code and is not verified |
| W2.5 | payee allowlist on, payee not listed | revert `PayeeNotAllowed` |
| W3.1 | unconfigured token (cap 0) | revert `CapExceeded` (default deny) |
| W3.2 | spend exactly up to cap | executed; the next 1 wei reverts `CapExceeded(token, spent, cap)` |
| W4.1 | amount = threshold | executes now (rule is `>`) |
| W4.2 | amount = threshold + 1 | `PaymentQueued`, returns pendingId ≠ 0, no transfer, cap not touched |
| W4.3 | `setTokenPolicy` with threshold > cap | revert |

## 5. `execute` / `executeWithToken` (W5, W6, W7)

| ID | Test | Expected |
|---|---|---|
| W5.1 | target = EOA | revert `TargetNotAllowed(…, NoCode)` |
| W5.2 | target = the wallet itself | revert `InvalidTarget` |
| W5.3 | target = a policy token (USDC) | revert `InvalidTarget` (T2) |
| W5.4 | each banned selector on a verified target: `transfer`, `transferFrom`, `approve`, `increaseAllowance`, `setApprovalForAll`, both ERC-721 `safeTransferFrom`, ERC-1155 `safeTransferFrom` / `safeBatchTransferFrom`, `permit` | revert `ForbiddenSelector` (parametrised test; check each selector with `cast sig` on the day) |
| W5.5 | calldata shorter than 4 bytes | defined behaviour (proposal: allowed, treated as a plain call) |
| W6.1 | `executeWithToken(DemoEscrow, USDC, 5, deposit…)` on a verified escrow | succeeds; allowance to escrow = 0 afterwards; spend + 5 (scene 2) |
| W6.2 | `GreedyTarget` pulls amount + 1 | whole tx reverts; allowance stays 0 |
| W6.3 | target pulls less than amount | succeeds; allowance reset to 0; spend counts the full `amount` (W6, decided 2026-12-09) |
| W6.4 | amount above threshold | revert `AboveThreshold` (D5) |
| W6.5 | `CallExecuted` fields | `codeHash`, `selector`, token, amount as sent |
| W7.1 | `execute` with value, no native policy | revert |
| W7.2 | `execute` with value under the native cap | succeeds, counted on `address(0)` |
| RE.1 | `ReentrantTarget` set as agent calls back into `pay` / `execute` during `executeWithToken` | revert `ReentrancyGuardReentrantCall` (T8) |

## 6. Cap window (D2: 24 × 1 h ring buffer)

| ID | Test | Expected |
|---|---|---|
| D2.1 | spend the full cap at hour 0 | blocked until the hour-0 bucket rolls out of the window |
| D2.2 | spend at 0:59, then again at 23:59 | the second spend is blocked |
| D2.3 | after 24 h | the full cap is available again |
| D2.4 | a stale bucket from more than 24 h ago is not counted (bucket reuse) | correct total |
| D2.5 | fuzz: random spend sequence + random time jumps | any 23 h window sums ≤ cap (the README guarantee) |
| D2.6 | `setTokenPolicy` lowers the cap below today's spend | further spend reverts; past spend is not erased (proposal) |

## 7. Pending queue (W4, W8, D3)

| ID | Test | Expected |
|---|---|---|
| W8.1 | `approve` | transfer done, `PaymentApproved` + `PaymentExecuted(kind=Approved)` (scene 4) |
| W8.2 | approved amount does not count against the cap (D3) | `spentInWindow` unchanged |
| W8.3 | `reject` | no transfer, `PaymentRejected`; second approve/reject reverts |
| W8.4 | `approve` after 7 days | revert `PendingExpired` |
| W8.5 | 21st open item | revert `PendingLimit` (T9) |
| W8.6 | recipient lost its quorum between queue and approve (`clear`) | `approve` reverts (W2 re-check) |
| W8.7 | approve while paused | works |
| W8.8 | wallet balance too low at approve time | reverts, item stays open |

| W8.9 | 20 open items, one expired | the 21st still reverts `PendingLimit`; after the owner rejects the expired one, a new item can be queued (decided 2026-12-09) |

## 8. Threats and limits

| Threat | Test |
|---|---|
| T1 | W2.2 |
| T2 | W5.3, W5.4 |
| T3 | F.4, F.7 |
| T4 | R2.1, R2.2 |
| T5 | deploy two OZ `ERC1967Proxy` instances → same codehash; verify one → the other passes **unless** `FLAG_DELEGATECALL` → F.9 |
| T6 | F.5, F.11, R4.1 |
| T7 | W1.3, W1.4, W1.5 + "stolen key" e2e (scene 3 part B) |
| T8 | RE.1 |
| T9 | W8.5 |
| T10 | none: a known limit, stated in the README |
| T11 | CREATE2 + SELFDESTRUCT in a later tx: the code and codehash stay (EIP-6780) |
| T12 | delegated EOA via forge-std `vm.signDelegation`: `isAllowed` → BelowQuorum; `pay` to it is denied by W2 (because `code.length > 0`). **Note for the README:** payments to 7702 smart-account EOAs need `manualAllow` |
| T13 | none: out of scope |

## 9. Invariants (handler-based; actors: agent, owner, a verifier, an attacker)

| ID | Invariant | Ghost variable |
|---|---|---|
| I1 | auto-executed spend in any window ≤ cap | sum of `PaymentExecuted(kind ∈ {Auto, Call})` per window |
| I2 | wallet allowance to every target ever called = 0 after each call | list of targets |
| I3 | no successful call or contract payment to a target with < k matches, unless `manualAllow` | log of successful targets + registry state at call time |
| I4 | open pending count ≤ 20 | `pendingOpen` |

Run with `runs = 256, depth = 50` locally; higher in Phase 5 if time allows.

## 10. Gas snapshots (`forge snapshot`, numbers go in the README)

`isAllowed` with 1, 3 and 10 verifiers · `pay` (auto) · `pay` (queued) · `executeWithToken` · `approve`.

## 11. Gaps found while writing this matrix (resolved 2026-12-09)

All five are now in `architecture.md`:

1. `setAllowDelegatecallCode(bool)` added (owner only, emits `DelegatecallCodeAllowed`) → test F.13.
2. `setVerifiers` rejects duplicates and `address(0)` → verifier-set tests in §3.
3. Expired pending items count toward the 20 until the owner rejects them (W8) → W8.9.
4. `executeWithToken` records the full authorised `amount` (W6) → W6.3.
5. EIP-7702 EOAs as payees: a known limit (architecture §10 item 7, T12) → T12 test.

## 12. As implemented (2026-12-18, Phase 1)

The tests follow this matrix. These are the differences, settled when the code was written:

| Matrix said | Code does | Why |
|---|---|---|
| W3.1: unconfigured token → `CapExceeded` | `TokenNotConfigured(token)` | Same default deny, but the reason is explicit for the dashboard |
| W5.2 / W5.3: `InvalidTarget` | `ForbiddenTarget(target)` | Naming only |
| W8.5 / W8.9: `PendingLimit` | `PendingLimitReached()` | Naming only |
| `CapExceeded(token, spent, cap)` | `CapExceeded(token, spent, amount, cap)` | The attempted amount helps the dashboard explain the revert |
| T11: CREATE2 + SELFDESTRUCT in a later tx | `test_T11_codeSwapAtVerifiedAddressIsDenied` (`vm.etch` swaps the code at a verified address → `BelowQuorum`) | A Foundry test is one transaction, so a contract created and self-destructed in it really is removed (EIP-6780 same-tx rule). The property that matters is that the firewall is keyed by code hash, not address, and the code-swap test checks exactly that |
| Mocks `GreedyTarget`, `FeeOnTransferToken` | `Puller` (pulls any amount, so it covers both "greedy" and "pulls less"); no fee-on-transfer token | No policy token in the demo charges fees |
| Invariants: `runs = 256, depth = 50` | Foundry default `depth = 500` | Runs in ≈ 20 s, so the deeper setting is kept |
| — | `DemoEscrow.t.sol` | Honest escrow paths, `runId` changes the code hash, `FakeEscrow.sweep` drains deposits |

Gas (from `vm.snapshotGasLastCall`, `packages/foundry/snapshots/`): `isAllowed` 24,171 / 47,631 / 129,750 gas with 1 / 3 / 10 verifiers · `pay` auto 55,905 · `pay` queued 180,254 · `executeWithToken` (escrow deposit) 304,577 · `approve` 82,658.

