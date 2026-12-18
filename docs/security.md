# Security notes

Filled in during Phase 5. Planned content:

- Threat model summary and how each threat (T1–T13 in `architecture.md` §6) is handled.
- Invariants I1–I4 and the fuzz/invariant tests that check them.
- Slither results and how each finding was handled.
- Known limits (`architecture.md` §10).

## Secret handling

- Keys live in encrypted Foundry keystores; API keys stay in the developer's OS keychain or a server-side environment variable.
- `scripts/secret-scan.sh` runs on every commit (via `.husky/pre-commit`): it blocks `.env` files, keystore files and JSON, runs gitleaks on the staged diff, and checks the diff against the developer's real secrets without printing them.
