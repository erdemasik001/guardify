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
| `VerificationRegistry` | ✅ `exact_match` | ✅ verified | ⏳ submitted, "Pending in queue" |
| `AgentWallet` | ✅ `exact_match` | ✅ verified | ⏳ submitted, "Pending in queue" |
| `DemoEscrow` | ✅ `exact_match` | ✅ verified | ⏳ submitted, "Pending in queue" |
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
