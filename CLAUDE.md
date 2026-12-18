# CLAUDE.md

Guardify: a smart wallet for AI agents on Base Sepolia (ChainShift 2026, PS-02). Scaffold-ETH 2, Foundry flavor.

## Rules

- Testnet only (Base Sepolia, chainId 84532). No mainnet, no real funds, no real personal data.
- Never print, log or commit secrets: private keys, keystore files or passwords, `.env` files, API keys. Keys come from Foundry keystores and the macOS Keychain. The pre-commit hook scans staged changes; never bypass it (`--no-verify`).
- The LLM API key is used server-side only, never in `packages/nextjs` client code.
- No code copied from earlier projects. Libraries and templates are listed in the README.
- Work on branches; merge into `main` by pull request.
- Repo content (code, comments, docs, commits) is in English.

## Commands

- `yarn chain` / `yarn deploy` / `yarn start`: local anvil, deploy, frontend.
- `yarn foundry:test` or `forge test` in `packages/foundry`.
- `yarn deploy --network baseSepolia --keystore <name>`; `yarn verify --network baseSepolia`.
