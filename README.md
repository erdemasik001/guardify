# Guardify

> Limits control how much. Guardify also controls where.

A smart wallet for AI agents that limits how much they spend, and also where: unverified contracts are refused on-chain.

Built for ChainShift 2026 (Hack4Hack), problem statement PS-02 "AI agents with onchain wallets", on Base Sepolia.

**Status:** in development (18–26 Dec 2026). This README grows with the build.

## How it works (planned)

Three on-chain guards on the agent's wallet:

1. **Daily cap**: a rolling 24-hour spending limit.
2. **Human approval**: payments above a threshold wait for the owner.
3. **Verified-code firewall**: the wallet only calls contracts whose code hash k-of-n independent verifiers matched to published source.

Design: [`docs/architecture.md`](docs/architecture.md). Evidence of what runs on-chain: [`docs/evidence.md`](docs/evidence.md).

## Contracts

| Contract | Role |
|---|---|
| `VerificationRegistry` | Permissionless attestations keyed by runtime code hash. Matches are sticky, mismatches are events only, `Flagged` is a veto (rules R1–R4) |
| `AgentWallet` | The agent's wallet. Enforces the cap, the approval threshold and the verified-code firewall on every payment and call (rules W1–W9) |
| `DemoEscrow` / `FakeEscrow` | Demo targets: an honest milestone escrow, and a lookalike with a hidden drain |

**Cap guarantee.** Spend is counted in 24 one-hour buckets. Automatically executed spend inside any 23-hour interval never exceeds the cap; a spend stops counting at the start of the 24th clock hour after the hour it was made in.

**Tests.** `forge test` runs 95 unit, fuzz and invariant tests (I1–I4). Coverage, Slither results and gas numbers are in [`docs/security.md`](docs/security.md) and [`docs/test-matrix.md`](docs/test-matrix.md) §12.

## Repository layout

| Path | What |
|---|---|
| `packages/foundry` | Solidity contracts, Foundry tests and deploy scripts |
| `packages/nextjs` | Owner dashboard (Scaffold-ETH 2): agent status, daily cap, pending approvals, activity with blocked attempts, verifier verdicts |
| `packages/verifier` | Verifier service (lib-sourcify, 402-style paid verification, on-chain attestations) |
| `packages/agent` | The payment agent: Claude with seven wallet tools, plus a deterministic fallback driver |
| `data/` | Demo addresses, invoices and the source bundles contracts advertise |
| `docs/` | Design, API and test documents |

## Development

```bash
yarn install
yarn chain          # local anvil
yarn deploy         # deploy to anvil
yarn start          # dashboard on http://localhost:3000
```

Base Sepolia: `yarn deploy --network baseSepolia --keystore <foundry-keystore-name>`.

### Dashboard

**Live: https://guardify-six.vercel.app** (Base Sepolia, read-only unless you connect the owner wallet)

`yarn start` serves the dashboard for the Base Sepolia deployment in `data/addresses.json`. The owner connects their wallet to approve, reject, revoke, restore or pause.

- Blocked attempts are reverted transactions, so they leave no log (architecture D7). `GET /api/activity` finds them through the explorer API and replays each one at the block before it to decode the custom error. It tries Etherscan v2 first (`ETHERSCAN_API_KEY` in `packages/nextjs/.env.local`, server-side only), then Blockscout, which needs no key.
- `yarn workspace @se-2/nextjs test` runs the unit tests against logs recorded from the Phase 3 live run.
- **Testing the owner buttons without the owner key:** start `anvil --fork-url https://sepolia.base.org --chain-id 31337`, then run the dashboard with `NEXT_PUBLIC_GUARDIFY_FORK=true`. On the fork only, impersonate the owner and `transferOwnership` to the burner wallet the page shows.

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

Erdem Aşık (contracts, agent, verifier service, live pitch) · Efeberk Zorlukol (dashboard, deck, video).

## License

MIT, see [`LICENCE`](LICENCE).
