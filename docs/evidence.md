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
| Basescan (Etherscan API v2) | ⏳ submitted twice, stuck at "Pending in queue"; retry later |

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
