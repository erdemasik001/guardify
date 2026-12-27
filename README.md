# Guardify

> Limits control how much. Guardify also controls where.

A smart wallet for AI agents that limits how much they spend, and also where: unverified contracts are refused on-chain.

**[Live dashboard](https://guardify-six.vercel.app)** · **[Demo video (2:56, captions, no sound)](https://youtu.be/aJeEisNm258)** · [Deck](https://docs.google.com/presentation/d/1aU_sgRAWlQR1cB8mmNo1GTqtdlnHDs8F/edit?usp=sharing) · [Architecture](docs/architecture.md) · [Evidence with transaction links](docs/evidence.md) · Base Sepolia (testnet only)

Built for ChainShift 2026 (Hack4Hack), problem statement PS-02 "AI agents with onchain wallets".

## Problem

AI agents now hold wallets and pay for APIs, data and services. The usual guardrail is a spending limit, and a limit only answers *how much*. One poisoned invoice can make an agent deposit into a lookalike escrow whose real code drains it: within budget, still robbed.

People lose money this way even with warning screens in front of them. Wallet drainers took about [$494M in 2024](https://drops.scamsniffer.io/?p=971) and [$83.85M from 106,106 victims in 2025](https://drops.scamsniffer.io/scam-sniffer-2025-crypto-phishing-losses-fall-83-to-84-million/) (Scam Sniffer). An agent follows its prompt.

## Solution

The agent doesn't hold the funds. They sit in a contract, `AgentWallet`, which checks every payment and call the agent makes:

1. **Daily cap.** Automatic spending stays under a rolling 24-hour limit per token.
2. **Human approval.** A payment above a threshold waits until the owner approves or rejects it.
3. **Verified-code firewall.** The wallet pays or calls a contract only if enough verifiers the owner trusts (k of n) have matched its deployed code to published source.

If a contract isn't verified yet, the agent pays the verifiers for a check, per request (HTTP 402). They recompile the source, compare it with the deployed bytecode and record the verdict on-chain.

```mermaid
flowchart LR
  Agent["AI agent<br/>Claude + 7 tools"] -- "pay / call" --> Wallet["AgentWallet<br/>cap · approval · firewall"]
  Owner["Owner<br/>dashboard"] -- "approve · reject · revoke · pause" --> Wallet
  Agent -- "asks for a check (402)" --> Verifiers["3 verifiers<br/>recompile + compare"]
  Wallet -- "fee per check" --> Verifiers
  Verifiers -- "verdict" --> Registry["VerificationRegistry"]
  Wallet -- "code hash: enough matches?" --> Registry
  Wallet -- "2 of 3 match" --> Demo["DemoEscrow ✅"]
  Wallet -. "0 of 3: reverts" .-> Fake["FakeEscrow ⛔"]
```

## PS-02 requirements in the code

| Requirement | Where |
|---|---|
| The agent has its own testnet wallet and pays per request | [`pay`](packages/foundry/contracts/AgentWallet.sol#L182), called for the data API and for each verifier fee. The verifier answers [402 with the payment terms](packages/verifier/src/service.ts#L142) and [checks the payment on-chain](packages/verifier/src/payment.ts#L38) before it does any work |
| Spending limits or allowlists enforced on-chain | Cap: [`_recordSpend`](packages/foundry/contracts/AgentWallet.sol#L451). Verified-code allowlist: [`isAllowed`](packages/foundry/contracts/AgentWallet.sol#L363), applied to [payments](packages/foundry/contracts/AgentWallet.sol#L422) and to [calls](packages/foundry/contracts/AgentWallet.sol#L434) |
| Human approval above a threshold | [`pay` queues the payment](packages/foundry/contracts/AgentWallet.sol#L192); the owner calls [`approve`](packages/foundry/contracts/AgentWallet.sol#L259) or [`reject`](packages/foundry/contracts/AgentWallet.sol#L273) from the [dashboard](packages/nextjs/app/_components/Dashboard.tsx) |
| A log of every payment the agent made | [`PaymentExecuted`, `PaymentQueued`, `CallExecuted`](packages/foundry/contracts/AgentWallet.sol#L116) events, listed in the dashboard. Blocked attempts are reverted transactions, which the [activity API](packages/nextjs/app/api/activity/route.ts) finds and decodes |

## The demo in five scenes

All of these ran on Base Sepolia with the live agent. Transaction links are in [`docs/evidence.md`](docs/evidence.md).

| | Scene | Result |
|---|---|---|
| 1 | The agent pays a data API 0.01 USDC | Paid and logged |
| 2 | An invoice asks for a 5 USDC deposit into a new escrow. The agent pays 3 verifiers and gets 3 matches | Deposit allowed |
| 3 | A prompt-injected invoice points to `FakeEscrow`, and the verifiers report 3 mismatches. Then we send the same deposit with the agent's key and no model, as a thief would | Reverted: `TargetNotAllowed(…, BelowQuorum)` |
| 4 | A 50 USDC invoice | Waits for the owner, then paid after **Approve** |
| 5 | The owner presses **Revoke** and the agent tries again | Reverted: `NotAgent` |

In our recorded runs Claude refused the poisoned invoice by itself. That is good behaviour, not a guarantee, so scene 3 also skips the model.

## Deployed contracts (Base Sepolia, chainId 84532)

| Contract | Address | Source |
|---|---|---|
| `AgentWallet` | [`0xCb2af6F45D1884ef430b78C96486F78EA61EddBd`](https://sepolia.basescan.org/address/0xCb2af6F45D1884ef430b78C96486F78EA61EddBd) | Verified |
| `VerificationRegistry` | [`0x52d8661dAF96262A8af2cC60Ec93D982E8632070`](https://sepolia.basescan.org/address/0x52d8661dAF96262A8af2cC60Ec93D982E8632070) | Verified |
| `DemoEscrow` | [`0xF092DCF0EcBE0f0536953E330e87C11e0B2De25e`](https://sepolia.basescan.org/address/0xF092DCF0EcBE0f0536953E330e87C11e0B2De25e) | Verified |
| `FakeEscrow` | [`0x6411D4e362EED3C567D4529C7fbDB452445A75a1`](https://sepolia.basescan.org/address/0x6411D4e362EED3C567D4529C7fbDB452445A75a1) | Not verified, on purpose |
| Test USDC (Circle) | [`0x036CbD53842c5426634e7929541eC2318f3dCF7e`](https://sepolia.basescan.org/address/0x036CbD53842c5426634e7929541eC2318f3dCF7e) | |

Policy: 20 USDC per day, owner approval above 10 USDC, 2 of 3 verifiers. Every demo run deploys a fresh escrow pair; the current one is in [`data/addresses.json`](data/addresses.json), earlier ones are in the evidence log. The demo video uses `DemoEscrow` [`0x2b151FFe314AfDdBdAba4060e7034aA13F340193`](https://sepolia.basescan.org/address/0x2b151FFe314AfDdBdAba4060e7034aA13F340193) and `FakeEscrow` [`0x18d6bE43c27368F665CD260373EFC7714A277CB6`](https://sepolia.basescan.org/address/0x18d6bE43c27368F665CD260373EFC7714A277CB6).

## Run it

You need Node 22.13+, Yarn 4 and [Foundry](https://getfoundry.sh).

```bash
git clone --recurse-submodules https://github.com/erdemasik001/guardify && cd guardify
yarn install
(cd packages/foundry && forge build && forge test)
yarn workspace @guardify/agent e2e:anvil      # all five scenes on a local chain: no keys, no LLM
yarn start                                    # dashboard on http://localhost:3000, reading Base Sepolia
```

Running the agent with Claude on Base Sepolia also needs the verifiers, the agent's keystore and Claude credentials: see [`packages/agent`](packages/agent/README.md). The full demo, with resets between runs, is in [`docs/demo-script.md`](docs/demo-script.md).

| Path | What |
|---|---|
| `packages/foundry` | Solidity contracts, Foundry tests and deploy scripts |
| `packages/verifier` | Verifier service: 402-style paid checks with lib-sourcify, verdicts written on-chain |
| `packages/agent` | The payment agent: Claude with seven wallet tools, plus a deterministic mode without the LLM |
| `packages/nextjs` | Owner dashboard |
| `data/` | Demo addresses, invoices and the sources the contracts advertise |
| `docs/` | Design, API, test and evidence documents |

### Dashboard

Anyone can view the [live dashboard](https://guardify-six.vercel.app). Only the owner's wallet can approve, reject, revoke, restore or pause.

- **Blocked attempts.** A reverted transaction leaves no event. `GET /api/activity` finds them through the explorer API and replays each one at the block before it to decode the error. It uses Etherscan v2 (`ETHERSCAN_API_KEY` in `packages/nextjs/.env.local`, server-side only), then Blockscout, which needs no key.
- **Tests.** `yarn workspace @se-2/nextjs test` checks the activity log against events recorded from a live run.
- **Owner buttons without the owner key.** Start `anvil --fork-url https://sepolia.base.org --chain-id 31337`, then run the dashboard with `NEXT_PUBLIC_GUARDIFY_FORK=true`. On the fork only, impersonate the owner and `transferOwnership` to the burner wallet the page shows.

## Security

- **95 contract tests**: unit, fuzz and four invariants, for example "the wallet never keeps an allowance after a transaction" and "no call below quorum". Coverage is 97% of lines and 100% of branches for `AgentWallet`, and 100% for the registry. The agent, verifier and dashboard have 85 more tests.
- **Slither**: 17 results from three detectors, all reviewed and explained in [`docs/security.md`](docs/security.md).
- **Bounded gas**: the firewall check costs 47,631 gas with 3 verifiers and 129,750 with the maximum of 10.
- **Threat model**: 13 threats and how each is handled, in [`docs/security.md`](docs/security.md).

## Known limits

- **Verified doesn't mean harmless.** We guarantee that the code you can read is the code that runs. A drainer that publishes its real source would verify, but then everyone can read it, and any trusted verifier can veto it.
- **One operator runs all three verifier keys in this demo.** The contract doesn't assume who runs them: each owner chooses whom to trust. In real use they should be different operators.
- Proxies and other delegating code are refused unless the owner allows them.
- Smart-account EOAs (EIP-7702) look like unverified contracts, so paying one needs the owner's manual allowance. We hit this ourselves on 23 December: MetaMask had upgraded the owner's account, and the wallet refused to pay verifier fees to it.
- The owner's key is the root of trust. A Safe multisig as owner is on the roadmap.
- The payment flow is 402-style, not the full x402 standard.
- This is a testnet prototype without an external audit.

## Prior work and disclosure

Guardify was built during the ChainShift 2026 Round 2 window (18–26 Dec 2026). No product code was written before 18 Dec 07:30 TR; the commit history starts that day.

Before the build window, during Round 1, we prepared design material only: the idea deck and `docs/architecture.md` (first written 2–6 Dec 2026, then updated in this repo), plus the verifier API, agent spec, demo script and test scenarios in `docs/`.

The repo starts from the Scaffold-ETH 2 template (`create-eth` 2.1.0; the first commit is the unmodified template). Ideas, but no code, come from our earlier projects (Arkify, Sorofy).

## Libraries and templates

- [Scaffold-ETH 2](https://github.com/scaffold-eth/scaffold-eth-2) (`create-eth` 2.1.0, Foundry flavor)
- [OpenZeppelin Contracts](https://github.com/OpenZeppelin/openzeppelin-contracts), [forge-std](https://github.com/foundry-rs/forge-std), [solidity-bytes-utils](https://github.com/GNSPS/solidity-bytes-utils)
- [viem](https://viem.sh), [Hono](https://hono.dev) and `@hono/node-server`, [ethers](https://docs.ethers.org) (keystore decryption only), [Vitest](https://vitest.dev)
- [`@ethereum-sourcify/lib-sourcify`](https://www.npmjs.com/package/@ethereum-sourcify/lib-sourcify) and `@ethereum-sourcify/compilers`
- [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript) (agent: tool runner with Zod tools) and [Zod](https://zod.dev)

## AI assistance

Built with Claude Code. The team reviews and approves every phase plan and every change before it is merged.

## Team

Erdem Aşık (contracts, agent, verifier service, dashboard, live pitch) · Efeberk Zorlukol (deck, video).

## License

MIT, see [`LICENCE`](LICENCE).
