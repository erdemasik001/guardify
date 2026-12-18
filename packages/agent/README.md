# @guardify/agent

The Guardify payment agent. Claude (`claude-opus-5-5`, through the Anthropic SDK's tool runner) pays the demo invoices from the AgentWallet with seven tools: `read_invoices`, `get_policy`, `check_contract`, `request_verification`, `pay`, `escrow_deposit` and `get_log`. The wallet decides on-chain; a refused call is sent anyway and shows up as a failed transaction. Spec: [`docs/agent-spec.md`](../../docs/agent-spec.md).

## Run (Base Sepolia)

Start the verifiers first: `yarn workspace @guardify/verifier start`.

```bash
yarn workspace @guardify/agent agent run                      # LLM mode, INV-001..004
yarn workspace @guardify/agent agent run --deterministic      # same tools in a fixed order, no LLM
yarn workspace @guardify/agent agent attempt INV-003 --no-llm # scene 3 part B: the agent key is stolen
yarn workspace @guardify/agent agent run --invoices INV-005   # scene 5, after the owner revokes the agent
```

- **Agent key:** the `guardify-agent` Foundry keystore. Its password comes from the macOS Keychain item `guardify-keystore`.
- **Claude credentials:** `ant auth login` (or `ANTHROPIC_API_KEY` exported for this process only). They are used here, server-side, and never in the frontend.
- **Run records:** each run writes one to `data/runs/` (gitignored).

## Test

```bash
yarn workspace @guardify/agent test                              # unit tests, no network
yarn workspace @guardify/agent e2e:anvil                         # five scenes on anvil, deterministic
yarn workspace @guardify/agent e2e:anvil --llm --repeat 5        # five scenes with Claude (billed)
```

Run `forge build` in `packages/foundry` before the anvil tests.
