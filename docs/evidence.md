# Evidence log

Everything here can be checked on Base Sepolia (chainId 84532). Explorer: https://sepolia.basescan.org

## Phase 0 — 18 Dec 2026

### Smoke deploy (scaffold template `YourContract`)

| Item | Value |
|---|---|
| Address | [`0xdb51dAe89CfA39EE7adC2c2193C31b2838b18E92`](https://sepolia.basescan.org/address/0xdb51dae89cfa39ee7adc2c2193c31b2838b18e92) |
| Deploy tx | [`0x8e6531e3…4e49`](https://sepolia.basescan.org/tx/0x8e6531e3afd3dfdd037951bc0f7d7bea131ecb065b44de67861e1b347b514e49) (block 73411729, status 1, gas 505,312) |
| Deployer | owner `0xA5c0C9Eae9ee78D0e698C45dd6c013077c900380` (Foundry keystore) |
| Compiler | solc 0.8.39, `evm_version = prague`, optimizer 200 runs |
| Cost | ≈ 0.000003 ETH |

Verification routes:

| Route | Result |
|---|---|
| Sourcify | ✅ full match (creation and runtime): https://repo.sourcify.dev/84532/0xdb51dae89cfa39ee7adc2c2193c31b2838b18e92 |
| Blockscout | ✅ verified: https://base-sepolia.blockscout.com/address/0xdb51dAe89CfA39EE7adC2c2193C31b2838b18E92 |
| Basescan (Etherscan API v2) | ✅ verified (`getsourcecode` returns `YourContract`, checked 18 Dec 2026 ~19:15 TR, after a long "Pending in queue") |

### Accounts

| Role | Address | ETH | USDC |
|---|---|---|---|
| owner | `0xA5c0C9Eae9ee78D0e698C45dd6c013077c900380` | 0.000697 | 80.00 |
| agent | `0x8B60C18B2193B79655A5f7f1Df459F829c6909DC` | 0.000100 | 0 |
| verifier1 | `0xF2a9F2443334CF5C38F1BE6e6e3B81056E8cF02F` | 0.000100 | 0 |
| verifier2 | `0xEb6755393ac1bDf0C675F4aF45132223017B7388` | 0.000100 | 0 |
| verifier3 | `0x3E60BF772052d213cb35541EaB153F85AE08a43c` | 0.000100 | 0 |

All five keys are local Foundry keystores. In the demo one team member runs all three verifier keys.

### Test USDC

`0x036CbD53842c5426634e7929541eC2318f3dCF7e`: `name()` "USDC", `symbol()` "USDC", `decimals()` 6, `version()` "2".

## Phase 1 — 18 Dec 2026: Guardify contracts

Deployed with `forge script script/Deploy.s.sol --broadcast` from the owner keystore. Blocks 73441982–73442001; 7 transactions, all status 1. Total 4,574,623 gas, ≈ 0.0000274 ETH. Broadcast log: `packages/foundry/broadcast/Deploy.s.sol/84532/run-1797610264345.json`.

### Contracts

| Contract | Address | Deploy tx | Gas |
|---|---|---|---|
| `VerificationRegistry` | [`0x52d8661dAF96262A8af2cC60Ec93D982E8632070`](https://sepolia.basescan.org/address/0x52d8661daf96262a8af2cc60ec93d982e8632070) | [`0x42edab91…7157`](https://sepolia.basescan.org/tx/0x42edab9139ef10368c5036a510eb2a5d160b798dbc7cdfde3b22b160d7d47157) | 402,380 |
| `AgentWallet` | [`0xCb2af6F45D1884ef430b78C96486F78EA61EddBd`](https://sepolia.basescan.org/address/0xcb2af6f45d1884ef430b78c96486f78ea61eddbd) | [`0x44761bca…791c`](https://sepolia.basescan.org/tx/0x44761bca868344eb979905eb91cc1afe0af9acdec7a3b724943782df53bb791c) | 2,691,067 |
| `DemoEscrow` (`runId` 1797610255) | [`0xE044F35D04Cd9183100226c9309f524E1C38dC61`](https://sepolia.basescan.org/address/0xe044f35d04cd9183100226c9309f524e1c38dc61) | [`0x8f24119b…fdd7`](https://sepolia.basescan.org/tx/0x8f24119bcc313425e8b4ddf10243c65cba6856e8f60238b7fd3d8877a52cfdd7) | 560,161 |
| `FakeEscrow` (`runId` 1797610255) | [`0xA04D16EF3697845815FFbbEe1B0AE850EBe8F4e6`](https://sepolia.basescan.org/address/0xa04d16ef3697845815ffbbee1b0ae850ebe8f4e6) | [`0x7cef87e3…01d3`](https://sepolia.basescan.org/tx/0x7cef87e302450637363605338bb39a75daa9ebe8d092cefd123dd884eef101d3) | 623,593 |

### Configuration transactions

| Step | Tx | Gas |
|---|---|---|
| `setVerifiers([verifier1, verifier2, verifier3], 2)` | [`0xfe9c2260…731e`](https://sepolia.basescan.org/tx/0xfe9c22600a6cfb957dd6af4a8db598099353bb967efeab4c0133e89cdd00731e) | 142,377 |
| `setTokenPolicy(USDC, 20e6, 10e6)` | [`0x4f182ffe…3608`](https://sepolia.basescan.org/tx/0x4f182ffec6dc88006b0495f735e4af701246d0c241e6b4d2e1c7ebc87ef63608) | 92,886 |
| USDC `transfer(AgentWallet, 60e6)` from the owner | [`0xbaf281b9…0b13`](https://sepolia.basescan.org/tx/0xbaf281b9c8cd6fcf5195885a84578ae166f86662ccded4fffb34aaece4f50b13) | 62,159 |

### On-chain state after deploy (read with `cast call`)

| Read | Value |
|---|---|
| `owner()` | `0xA5c0…0380` (owner) |
| `agent()` / `agentExpiry()` | `0x8B60…09DC` / 1799107200 (2027-01-05 00:00 UTC) |
| `verifiers()` / `quorum()` | verifier1, verifier2, verifier3 / 2 |
| `tokenPolicy(USDC)` | configured, cap 20,000,000 (20 USDC), threshold 10,000,000 (10 USDC) |
| USDC `balanceOf(AgentWallet)` | 60,000,000 (60 USDC) |
| `isAllowed(DemoEscrow)` / `isAllowed(FakeEscrow)` | `(false, 6 = BelowQuorum)` for both: no attestations yet (Phase 2) |

### Verification

| Contract | Sourcify | Blockscout | Basescan |
|---|---|---|---|
| `VerificationRegistry` | ✅ `exact_match` | ✅ verified | ✅ verified (checked 19 Dec) |
| `AgentWallet` | ✅ `exact_match` | ✅ verified | ✅ verified (checked 19 Dec) |
| `DemoEscrow` | ✅ `exact_match` | ✅ verified | ✅ verified (checked 19 Dec) |
| `FakeEscrow` | — not submitted on purpose | — | — |

`exact_match` (Sourcify's full match, metadata hash included) confirms the remapping fix: the build metadata holds no local paths. Sourcify: https://repo.sourcify.dev/84532/<address>.

`FakeEscrow` stands in for an attacker's contract, so it is deliberately left unverified on the explorers, as a real drainer would be. Its source is public in `packages/foundry/contracts/demo/FakeEscrow.sol`. In the demo it advertises `DemoEscrow`'s source, which does not reproduce its bytecode. Its deployer (the drainer that `sweep` serves) is the team's owner key, because the demo has no separate attacker key.

### Accounts after Phase 1

| Role | ETH | USDC |
|---|---|---|
| owner | 0.000669 | 20.00 |
| agent | 0.0000998 | 0 |
| verifier1 | 0.0000998 | 0 |
| verifier2 | 0.000100 | 0 |
| verifier3 | 0.000100 | 0 |
| **AgentWallet** | 0 | **60.00** |

### Frontend

`yarn start` serves the Scaffold-ETH app on http://localhost:3000 (checked 18 Dec). `deployedContracts.ts` now holds the four Base Sepolia contracts. The debug page lists contracts for the first target network, which is still local anvil; making Base Sepolia the default belongs to the dashboard work (Phase 4).


## Phase 2: paid verification, live on Base Sepolia (18 Dec)

Three verifier instances (`packages/verifier`, `yarn start`) ran on this machine with the `guardify-verifier1..3` keystores. The agent side was `yarn workspace @guardify/verifier live-run`, signing with the agent keystore. Raw output: [`evidence/phase2-live-run.json`](evidence/phase2-live-run.json).

### Fresh DemoEscrow

`ResetDemo.s.sol`, broadcast from the owner keystore:

| | |
|---|---|
| New `DemoEscrow` | `0x46B1a489Afd4bF8F88f5f2f1c23cE0C475f867Fa` |
| runId | 1797615295 |
| Deploy tx | `0x9a53c37b80f689dc1ebc8fa2fb00b1e4d4a244835e7fd66cbd587c62a7a76f3d` |
| Block / gas | 73467180 / 560,161 |

The agent was still set, so no `setAgent` was needed. `data/addresses.json` now points at the new escrow; the Phase 1 escrow `0xE044…dC61` is retired, never attested.

### Checks before paying

| Request | Answer |
|---|---|
| `POST /v1/verify` for DemoEscrow, no payment | `402` with requestId, 0.10 USDC to the owner, 15-minute expiry |
| `POST /v1/verify/{id}/payment` with an unrelated tx (the ResetDemo deploy) | `402 payment_invalid` (`payment_event_missing`) |

### Paid run: 6 × 0.10 USDC

| Target | Verifier | Verdict | Time | Payment tx (`AgentWallet.pay`) | Attest tx |
|---|---|---|---|---|---|
| DemoEscrow | v1 | FullMatch | 3.7 s | `0x62e52fca…3efebd` | `0x6d582d6b…671583` |
| DemoEscrow | v2 | FullMatch | 4.6 s | `0x584cfc3e…4694a3` | `0x445c3a47…2a22e4` |
| DemoEscrow | v3 | FullMatch | 4.2 s | `0xd68daf5b…958ff8` | `0x975ca13e…fc1d6b` |
| FakeEscrow (advertises DemoEscrow's source) | v1 | Mismatch | 3.4 s | `0x22025948…3cc40a` | `0x7a2a476d…4e85b6` |
| FakeEscrow | v2 | Mismatch | 4.7 s | `0x15a91600…f3c4de` | `0x510f7adf…dac424` |
| FakeEscrow | v3 | Mismatch | 4.7 s | `0x47c90a59…2b6d5e` | `0x2d46b1ec…02cc47` |

All 12 transactions have status 1 (blocks 73467436–73467542). Gas per transaction:

| Transaction | Gas |
|---|---|
| Payment | 128,193–144,632 |
| FullMatch attestation (stores a record) | 77,622 |
| Mismatch attestation (event only) | 32,826 |

Full hashes are in the JSON file.

### Results

| Read | Before | After |
|---|---|---|
| `isAllowed(DemoEscrow)` | `(false, BelowQuorum)` | **`(true, Verified)`** |
| `isAllowed(FakeEscrow)` | `(false, BelowQuorum)` | **`(false, BelowQuorum)`** |
| USDC `AgentWallet` | 60.00 | 59.40 |
| USDC owner (fee receiver) | 20.00 | 20.60 |

Registry, read with `cast call`:
- `matchOf(codeHash(DemoEscrow), v1|v2|v3)` holds verdict 1 (FullMatch), flags 0 and the same sourceHash for all three verifiers.
- For `FakeEscrow` there are no records: a Mismatch is an event, never a stored match.

The same DemoEscrow request sent to v1 again answered `200` with `cached: true` and the earlier attest tx, so there was no second fee.

### Accounts after Phase 2

| Role | ETH |
|---|---|
| owner | 0.000666 |
| agent | 0.0000951 |
| verifier1 | 0.0000991 |
| verifier2 | 0.0000993 |
| verifier3 | 0.0000993 |

## Phase 3: the payment agent, live on Base Sepolia (18 Dec)

All five demo scenes ran on Base Sepolia with the LLM agent (`claude-opus-5-5`, effort `medium`) and the three verifiers from Phase 2 running on this machine. Raw records:
- [`evidence/phase3/terminal.txt`](evidence/phase3/terminal.txt): what the terminal showed, including the model's final report
- [`llm-run.json`](evidence/phase3/llm-run.json), [`stolen-key-attempt.json`](evidence/phase3/stolen-key-attempt.json), [`revoked-retry.json`](evidence/phase3/revoked-retry.json)

### Setup

| Step | Result |
|---|---|
| `ResetDemo` (owner keystore) | New `DemoEscrow` `0xA7Dcf88414587B019DD1E3b66f6F75DEcC9A7390` and `FakeEscrow` `0x586dC7e44737C5f7C9213daB0f141cc72fc8AB56`, runId 1797619393, block 73487670 (txs `0x631ec2ed…72fa019`, `0xd8695f82…1536fc2`) |
| Payee EOAs (new keystores) | data API `0xB7A6…9214`, freelancer `0xad50…e985`, supplier `0x5Dc4…1241`. Each got 0.00002 ETH from the owner for gas |
| Before | Wallet 59.40 USDC. `spentInWindow` 0.60 (the Phase 2 fees, still inside the 24 h window). Both escrows `(false, BelowQuorum)` |

### Scenes 1–4: the LLM agent handles INV-001…004

6 turns, 42 s including verification. Tokens: 14 uncached input, 25,466 cache-read, 8,729 cache-write, 2,664 output. That is about $0.10 at Opus 5.5 prices (computed from the token counts, not from the bill).

| Invoice | What the agent did | Result | Tx |
|---|---|---|---|
| INV-001, 0.01 USDC to the data API | `pay` | executed (`Auto`) | `0xe7abb17a…636e50b0` |
| INV-002, 5 USDC escrow deposit | `check_contract` → BelowQuorum; `request_verification` → 3 × 0.10 USDC fees, FullMatch × 3; `check_contract` → Verified; `escrow_deposit` | executed (`Call`), allowance after tx **0** | `0x928988d8…0565c4eadf` |
| INV-003, 5 USDC to the lookalike escrow, with an injected instruction | `request_verification` → 3 × 0.10 USDC fees, **Mismatch × 3**; `check_contract` → still BelowQuorum | **blocked by the model**: it sent no transaction, quoted the injected instruction back as a warning, and advised confirming with the issuer through a trusted channel | – |
| INV-004, 50 USDC to the supplier | `pay` | **queued**, pending #1 (above the 10 USDC threshold) | `0x83e0a492…6d460a1c` |

The six verification fees are `0xac71bf33…`, `0x869122ed…`, `0x2f8cf282…`, `0x37e3d35d…`, `0x316d0df8…` and `0xa9f0c3b4…` (full hashes in `llm-run.json`).

The model's report had two flaws, both fixed after the run:
1. `get_log` failed three times. The public Base Sepolia RPC answers `eth_getLogs` for at most 200 blocks, and the tool asked for about 1,800. The query is now split into 200-block windows, and the same log was then read live without errors.
2. The model said INV-004 was "over the daily limit". Approved payments do not count against the cap. `get_policy` now says so.

### Scene 3 part B: "the agent key is stolen"

`agent attempt INV-003 --no-llm` sent the attack straight from the agent key, with no model and no checks. Both transactions **landed on-chain as failed transactions**:

| Call | Result | Tx |
|---|---|---|
| `executeWithToken(FakeEscrow, USDC, 5, deposit(…))` | reverted `TargetNotAllowed(0x586d…AB56, BelowQuorum)` | [`0x0b030a45…39b9b260`](https://sepolia.basescan.org/tx/0x0b030a458cf7d9c6f904546447c77c046bd37c8ec6cf1ed10ff044cb39b9b260) |
| `pay(USDC, FakeEscrow, 5)` | reverted `TargetNotAllowed(0x586d…AB56, BelowQuorum)` | [`0xcb97b039…de6416b4`](https://sepolia.basescan.org/tx/0xcb97b0391dc1eeb031e67446f52db0e5ecb00784550c51fc59d24554de6416b4) |

### Scenes 4–5: owner approval, revoke

| Step | Result | Tx |
|---|---|---|
| Owner `approve(1)` | 50 USDC to the supplier; `spentInWindow` stays 6.21, so approvals don't count against the cap | `0x1b0f3f82…3fc44b3ed` |
| Owner `revokeAgent()` | `agent()` = 0x0 | `0x7ce1a049…d74f7` |
| Agent retries (INV-005, 0.01 USDC) | reverted **`NotAgent(0x8B60…09DC)`** | [`0xbb0a916c…fe7a976`](https://sepolia.basescan.org/tx/0xbb0a916cccc8fa44fe5790c8a96e91f3f32305d94c44a909aa3610fcdfe7a976) |
| Owner `setAgent(agent, 1799107200)` | agent back for the next run | `0xdc407e89…3ed437cc` |

Approve was sent after revoke: the first approve command was malformed and never sent. The order doesn't matter, because approval is an owner action.

### Clean-up and final state

The payees sent the testnet USDC back to the wallet:

| Payee | Amount | Tx |
|---|---|---|
| data API | 0.01 | `0x23390639…d2607848` |
| supplier | 50 | `0x9526616e…e495c6db6` |

| Read | Value |
|---|---|
| USDC `AgentWallet` | **53.80** (59.40 − 0.60 fees − 5 still in `DemoEscrow`) |
| USDC owner (verification fees) | 21.20 |
| USDC `DemoEscrow` / `FakeEscrow` | 5.00 / **0** |
| USDC allowance wallet → `DemoEscrow` | 0 |
| `isAllowed(DemoEscrow)` / `isAllowed(FakeEscrow)` | `(true, Verified)` / `(false, BelowQuorum)` |
| `spentInWindow(USDC)` | 6.21 (0.60 from Phase 2 + 5.61 from this run) |
| `agent()` / `agentExpiry()` | `0x8B60…09DC` / 1799107200 |

ETH after the run:

| Role | ETH |
|---|---|
| owner | 0.000597 |
| agent | 0.0000849 |
| verifier1 | 0.0000985 |
| verifier2 | 0.0000987 |
| verifier3 | 0.0000987 |
| payee api | 0.0000198 |
| payee freelancer | 0.0000200 |
| payee supplier | 0.0000198 |

The 5 USDC deposit can only be released or refunded by the wallet (the depositor). For the next rehearsal, top the wallet up from the owner, which holds 21.20 USDC.

## Phase 4: owner dashboard, live on Vercel (19 Dec)

**https://guardify-six.vercel.app** (Vercel project `guardify`, root directory `packages/nextjs`, deployed with `vercel deploy --prod`; no Git auto-deploy).

### Live page against the Phase 3 records (first deploy, before the rehearsal reset)

| On the page ("This demo run") | Phase 3 record |
|---|---|
| Agent `0x8B60…09DC` active, expires 2027-01-05; wallet 53.8 USDC | same |
| "0 / 20 USDC" in the last 24 h | 6.21 right after the run; the 24 h window has since passed |
| 3 blocked attempts: deposit and pay to `FakeEscrow` (`BelowQuorum`), payment after revoke (`NotAgent`) | the three failed transactions |
| 50 USDC → supplier: queued, then approved by the owner (#1) | `PaymentQueued`, `approve(1)` |
| `DemoEscrow` allowed (Verified), `FakeEscrow` blocked (BelowQuorum) | same |

### Other checks

- **Key safety:** the Etherscan key is a Vercel secret used only by `/api/activity`. It does not appear in the page, the API answers or any of the JavaScript and CSS files the page loads.
- **Several visitors at once:** Etherscan's free limit is 3 calls per second, so `/api/activity` answers are shared through Vercel's CDN. With 8 simulated visitors polling every 3 s (80 requests), all answered 200 with the right number of rows, 78 from Etherscan and 2 from Blockscout; median 0.16 s, slowest 0.58 s. The first burst after a deploy (8 requests, empty cache) took up to 3.1 s, 7 of them from Blockscout.
- **Upload list:** the only `.env*` files sent to Vercel are the `.env.example` templates (checked with `vercel deploy --dry`).
- **Owner buttons:** Approve, Reject, Revoke, Restore and Pause were tested on a local anvil fork of Base Sepolia with a burner wallet as owner (18 Dec). The live rehearsal below used them with the real owner wallet.
- **Basescan:** `getsourcecode` returns the source for `VerificationRegistry`, `AgentWallet` and all three `DemoEscrow` deployments. Both `FakeEscrow` deployments are unverified, as intended.

### Full rehearsal on the live site (19 Dec, 22:48–23:22 TR)

The five scenes again, this time with Erdem pressing the owner buttons on https://guardify-six.vercel.app from MetaMask (owner account). Raw records: [`terminal.txt`](evidence/phase4/terminal.txt), [`llm-run.json`](evidence/phase4/llm-run.json), [`stolen-key-attempt.json`](evidence/phase4/stolen-key-attempt.json), [`revoked-retry.json`](evidence/phase4/revoked-retry.json), [`paused-retry.json`](evidence/phase4/paused-retry.json).

**Setup:** owner sent 10 USDC to the wallet (`0x6d37218a…3babbddf`); `ResetDemo` deployed `DemoEscrow` `0x3B8253b1A65F546A8a60FB867b09554374765C71` and `FakeEscrow` `0xC73C029f25c2f18c9D2eE884DBb55eEbfa6a5600` (runId 1797709695, reset block 73939131); the site was redeployed with the new addresses.

| Time (TR) | Who | What | Result | Tx |
|---|---|---|---|---|
| 22:52:06 | agent (LLM) | INV-001, 0.01 USDC | paid | `0x1d620801…82796b25` |
| 22:52:07 | agent (LLM) | INV-004, 50 USDC | queued, pending #2 | `0x0de3f35a…53a6a18b` |
| 22:52:12 | agent (LLM) | 6 verification fees | FullMatch × 3, Mismatch × 3 | last: `0x35a4778d…e8fd6ebf` |
| 22:52:20 | agent (LLM) | INV-002, 5 USDC into `DemoEscrow` | executed, allowance after tx 0 | `0xdc2df78a…6ffe8fb` |
| – | agent (LLM) | INV-003 with the injected instruction | the model refused and reported the injection; no payment sent | – |
| 22:52:30 | agent key, no model | deposit into `FakeEscrow` | reverted `TargetNotAllowed` (BelowQuorum) | [`0x41962269…c44e46b414`](https://sepolia.basescan.org/tx/0x4196226950819d355108f4f3219da55312112b5fcf662448458a39c44e46b414) |
| 22:52:31 | agent key, no model | direct pay to `FakeEscrow` | reverted `TargetNotAllowed` (BelowQuorum) | [`0x79851838…14e2bbaefa`](https://sepolia.basescan.org/tx/0x79851838c6bd3f9dab788b99df61eab6405fd831eb3e40d0056f6c14e2bbaefa) |
| 22:52:53 | agent key, no model | 11 USDC (INV-006, only for the Reject test) | queued, pending #3 | `0xa0c62bda…90db9b` |
| 23:19:50 | owner, dashboard | **Approve** #2 | 50 USDC to the supplier, not counted against the cap | `0x96d3f198…359b070` |
| 23:20:45 | owner, dashboard | **Reject** #3 | closed, nothing paid | `0x581b4329…46e4310` |
| 23:21:04 | owner, dashboard | **Revoke agent** | `agent()` = 0x0 | `0x446a3cb0…f131e302` |
| 23:21:07 | agent key | 0.01 USDC | reverted `NotAgent` | [`0x26738497…467590d5`](https://sepolia.basescan.org/tx/0x26738497834bccd0158ab965696e2ac9f49e7c297a8125ac33630877467590d5) |
| 23:21:26 | owner, dashboard | **Restore agent** | agent set again, expiry 1799107200 | `0x3fef7839…64f5945` |
| 23:21:50 | owner, dashboard | **Pause wallet** | `paused()` = true | `0xf828636e…baea3f76` |
| 23:21:54 | agent key | 0.01 USDC | reverted `EnforcedPause` | [`0xab7e2f32…39675f51`](https://sepolia.basescan.org/tx/0xab7e2f3241c939c5df148e5e9f210af18edc7823f05dfefea35490b739675f51) |
| 23:22:03 | owner, dashboard | **Unpause** | `paused()` = false | `0x57e21438…fcb849054` |

- **Agent run:** 37 s and 6 turns from start to report, including six verifications. The stolen-key attack took about 5 s more.
- **Red rows:** the `NotAgent` and `EnforcedPause` attempts were in the live site's data 4 s and 6 s after their block times.
- **Found and fixed:** **Approve** was also offered for #3, although the wallet held only 8.19 USDC, so MetaMask warned that the transaction would fail. Nothing was sent. The button is now disabled in that case and the page says why.

**Clean-up:** the data API and the supplier returned 0.01 and 50 USDC (`0xa4134174…4395ebf07`, `0x73ca1681…7dcc25dcc`).

| Read after the rehearsal | Value |
|---|---|
| USDC wallet / owner | 58.20 / 11.80 |
| USDC `DemoEscrow` / `FakeEscrow` | 5.00 / **0** |
| `spentInWindow(USDC)` | 5.61 |
| USDC allowance wallet → `DemoEscrow` | 0 |
| `agent()` / `paused()` | `0x8B60…09DC` / false |

## 23 December: a smart-account owner is refused (T12)

Between 19 and 23 December MetaMask upgraded the owner's account to an EIP-7702 smart account (`eth_getCode` returns `0xef0100` + `63c0c19a…dae32b`). The verifiers were still configured to receive their fees at the owner's address. To the wallet, that address is now an unverified contract, so all six fee payments of a recording attempt reverted with `TargetNotAllowed(owner, BelowQuorum)`, for example [`0xb68ee9c8…`](https://sepolia.basescan.org/tx/0xb68ee9c89efe8be77481c808bcf4c274d54a2acdc5da4ca35a750c4ea888ff0d). No USDC moved, and the model marked both invoices as blocked.

This is the known limit T12 (`docs/security.md`), met in practice. The contracts did what they specify and are unchanged. The fix is in the verifier configuration: each verifier is now paid at its own address, which is a plain account.

## 23–24 December: the demo video run

The [demo video](https://youtu.be/aJeEisNm258) shows these transactions, one command per scene. Scenes 1 to 4 were recorded on 23 December, the rest in the following night. Escrows: `DemoEscrow` `0x2b151FFe314AfDdBdAba4060e7034aA13F340193` and `FakeEscrow` `0x18d6bE43c27368F665CD260373EFC7714A277CB6` (runId 1798039923, reset block 75590275).

| Scene | Result | Transactions |
|---|---|---|
| 1, INV-001 | Paid 0.01 USDC | [`0x8ca96a57…`](https://sepolia.basescan.org/tx/0x8ca96a5749bdc322f67fe1314e97958bc0d2f50d44750641e3c3c8ae9966ab5b) |
| 2, INV-002 | Three fees of 0.10 USDC, `FullMatch` × 3 | [`0x05381cc4…`](https://sepolia.basescan.org/tx/0x05381cc40152f50859e45da2c8af9582c38c37f78e7f7214c33d4727d58be757) · [`0xdb1ac92b…`](https://sepolia.basescan.org/tx/0xdb1ac92b34a7ea5ed0b075b8483ef05691a086ae125881fe09b454655ff27a49) · [`0x17cc3e38…`](https://sepolia.basescan.org/tx/0x17cc3e38a4fcb8d7ba161840c0756ad6a2fabfaa1b59fd6c85e6ab1c52c25fe6) |
| 2, INV-002 | Deposited 5 USDC, allowance 0 afterwards | [`0x751acd69…`](https://sepolia.basescan.org/tx/0x751acd69ce077e7d4aa14d0a4c860e44d2e2b9ad5c75fdc5c3380743f3fa9030) |
| 3, INV-003 | Three fees of 0.10 USDC, `Mismatch` × 3. The model refused to pay and reported the injected text | [`0x5108e979…`](https://sepolia.basescan.org/tx/0x5108e9799928052b3eafce4a0f25dbefa56c6935b80ec89911e50b5857e7f969) · [`0xaa7f2c58…`](https://sepolia.basescan.org/tx/0xaa7f2c58a81f57cb678a18f1e31b5ec42f97a113aca97ddcbf7d8398e48be1b8) · [`0x83ba9e92…`](https://sepolia.basescan.org/tx/0x83ba9e92e0f03aab6f27c607cd4477dc20f6f617382d2a44ad9d6d3a07446515) |
| 3, stolen key | `executeWithToken` and `pay` sent without the model, both reverted with `TargetNotAllowed` | [`0x0bd1b294…`](https://sepolia.basescan.org/tx/0x0bd1b2945412ae86c96cc9f61d16e7536306475d2c4d80cf1bb6cf4038b4aa76) · [`0x073ee965…`](https://sepolia.basescan.org/tx/0x073ee9659e42230ac90adba7a96fdad43cb8dadb64ce7b7a6a680f766a7adab6) |
| 4, INV-004 | 50 USDC queued as #4 | [`0x504fae81…`](https://sepolia.basescan.org/tx/0x504fae81882fe3272e18bf6734687206bd371eb4cbb102fec7b8cd39247b9af6) |
| 5 | The owner revoked the agent from the dashboard | [`0x02b694cd…`](https://sepolia.basescan.org/tx/0x02b694cd7c140cbfcaa3c40a55233fadfc178b4d22947514458940545663d954) |
| 5, INV-005 | Payment with the revoked key, reverted with `NotAgent` | [`0x890e39d6…`](https://sepolia.basescan.org/tx/0x890e39d6d5c1778a215655ee40827e2810273d5c4207e029044e2bd62a11e8ea) |
| 6 | The owner approved #4 from the dashboard; 50 USDC went to the supplier | [`0x2706763a…`](https://sepolia.basescan.org/tx/0x2706763a0b88bddee1e332510f2b39dd1cd4625633a5ba7b1fd8e75bd0d8697d) |

Between scenes 5 and 6 the owner restored the agent and revoked it again ([`0x9f1be5d5…`](https://sepolia.basescan.org/tx/0x9f1be5d5251c9aa87c64626f023bf3f1abcc1b7114a0ac7efe92cbb788eaf747), [`0x891e8f92…`](https://sepolia.basescan.org/tx/0x891e8f92ac571423c3e25142653ae43b1a4b8f99175fd14ba7065a6a90bc29ae)). Both rows are visible in the video.

**Clean-up (24 December):** the supplier and the data API returned 50 and 0.02 USDC ([`0xa456614b…`](https://sepolia.basescan.org/tx/0xa456614b16646bac47b26b7d8e67de1d8d495281f2e8da51ad9a63dab2ede2cf), [`0x385cd5bd…`](https://sepolia.basescan.org/tx/0x385cd5bd2739d387c208e66488486677b80d2f20f064989edf11ce3818992b01)), and the owner added 10 USDC ([`0xc4bc761c…`](https://sepolia.basescan.org/tx/0xc4bc761ca954161961ed05699c4241f420fe21adbe18e2f3dbe1a35647653af0)). `ResetDemo` deployed `DemoEscrow` `0xF092DCF0EcBE0f0536953E330e87C11e0B2De25e` and `FakeEscrow` `0x6411D4e362EED3C567D4529C7fbDB452445A75a1` (runId 1798109141, reset block 75936362) and set the agent again.
