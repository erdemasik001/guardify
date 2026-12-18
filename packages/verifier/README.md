# @guardify/verifier

The Guardify verifier service: recompiles a contract's published source with lib-sourcify, compares it with the code deployed on-chain, and writes the verdict to `VerificationRegistry`. Callers pay a small USDC fee from their `AgentWallet` first (a 402-style flow). Spec: [`docs/verifier-api.md`](../../docs/verifier-api.md).

## Run

```bash
yarn workspace @guardify/verifier start            # v1, v2, v3 on ports 8701–8703 (Base Sepolia)
VERIFIERS=v1,v2 yarn workspace @guardify/verifier start
```

Each instance signs with its own Foundry keystore (`guardify-verifier1..3`). The keystore password is read from the macOS Keychain item `guardify-keystore` (or the file named by `GUARDIFY_KEYSTORE_PASSWORD_FILE`). Keys are never logged or returned.

## Test

```bash
yarn workspace @guardify/verifier test             # unit tests (vitest)
yarn workspace @guardify/verifier e2e:anvil        # full flow on a local anvil chain; run `forge build` first
yarn workspace @guardify/verifier export-sources   # rebuild data/sources from forge output
```

## Layout

| File | What |
|---|---|
| `src/service.ts` | request → 402 → payment → job → attest; cache; limits |
| `src/payment.ts` | receipt check: `PaymentExecuted` from the wallet + USDC `Transfer` in the same tx |
| `src/compare.ts` | lib-sourcify comparison and verdict mapping |
| `src/flags.ts` | `FLAG_DELEGATECALL` opcode sweep |
| `src/chain.ts` | viem RPC access and the `attest` transaction |
| `src/server.ts` | HTTP routes (Hono) |
| `src/main.ts` | starts the instances from `config/*.json` |
| `spike/` | Phase 0 lib-sourcify spike (decision D1), kept for the record |
