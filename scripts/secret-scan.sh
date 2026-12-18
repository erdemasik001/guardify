#!/usr/bin/env bash
# Pre-commit secret scan. Fails the commit if staged changes look like they contain a secret.
# Never prints a secret value.
set -euo pipefail

fail() { echo "secret-scan: $1" >&2; exit 1; }

staged=$(git diff --cached --name-only --diff-filter=ACMR)
[ -z "$staged" ] && exit 0

# 1. Files that must never be committed.
while IFS= read -r f; do
  case "$f" in
    *.env.example|*.env.*.example) ;;
    .env|*/.env|.env.*|*/.env.*) fail "env file staged: $f" ;;
    keystores/*|*/keystores/*) fail "keystore path staged: $f" ;;
  esac
  if [ -f "$f" ] && grep -qE '"ciphertext"[[:space:]]*:' "$f" 2>/dev/null && grep -qE '"crypto"[[:space:]]*:' "$f" 2>/dev/null; then
    fail "file looks like a keystore JSON: $f"
  fi
done <<< "$staged"

# 2. gitleaks on the staged diff.
command -v gitleaks >/dev/null 2>&1 || fail "gitleaks is not installed (brew install gitleaks)"
gitleaks git --pre-commit --staged --redact --no-banner --log-level error . >&2 \
  || fail "gitleaks found a possible secret (see redacted report above)"

# 2b. Anthropic keys of any length (gitleaks only matches the full-length format).
if git diff --cached -U0 | grep -E '^\+' | grep -qE 'sk-ant-[a-z]+[0-9]*-[A-Za-z0-9_-]{20,}'; then
  fail "staged diff contains something that looks like an Anthropic API key"
fi

# 3. Exact match against our real secrets in the macOS Keychain (skipped elsewhere).
if command -v security >/dev/null 2>&1; then
  patterns=$(
    for svc in guardify-etherscan guardify-anthropic guardify-keystore; do
      v=$(security find-generic-password -s "$svc" -w 2>/dev/null || true)
      [ -n "$v" ] && printf '%s\n' "$v"
    done
  )
  if [ -n "$patterns" ]; then
    if git diff --cached -U0 | grep -qF -f <(printf '%s\n' "$patterns" | grep -v '^$'); then
      unset patterns
      fail "staged diff contains a value stored in the Keychain"
    fi
  fi
  unset patterns
fi
exit 0
