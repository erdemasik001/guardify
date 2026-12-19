# Guardify — Video (≤ 3 min) and live demo (5 min) script (E3)

> Written 2026-12-05. Scenes and invoices: `demo-invoices.md`. Rules: `architecture.md` §4–5. Slide text: `deck/slides.md`.
> Roles (updated 2026-12-17): **Erdem** gives the whole live pitch alone: slides, screen (terminal, dashboard, Basescan) and Q&A. **Efeberk** narrates the video and may join the pitch if free, but nothing depends on it (rules do not require every member at the pitch; checked 17 Dec).
> Language: English. Pace ≈ 140 words/min, so the video voice-over stays under ~400 words.

## 0. Screen setup (same for video and live)

| Area | Content |
|---|---|
| Left ½ | Terminal: `agent run` output with one line per tool call, colour-coded (green = executed, red = reverted, amber = queued) |
| Right ½ | Dashboard (https://guardify-six.vercel.app, "This demo run" tab), owner wallet connected, zoomed to 125% |
| Browser tab 2 | Basescan, already open on the AgentWallet address |
| Browser tab 3 | Basescan tx page for the scene 3 revert (opened during the run) |

- Before recording: run `ResetDemo` (fresh `DemoEscrow` and `FakeEscrow`, agent re-set). Commit and redeploy `data/addresses.json` afterwards: the live dashboard reads the new escrow addresses and the start of "This demo run" at build time (`vercel deploy --prod --force`, about 3 min; `--force` skips the build cache, which on 19 Dec published an old version of the page). Clear the terminal, hide bookmarks and notifications, set a 1920×1080 window.
- Font size: terminal ≥ 18 pt. Each tool-call line must be readable on a phone.

## 1. Video, ≤ 3:00 (recorded 24–25 Dec)

Record each scene as its own clip and cut out the waiting (Base Sepolia blocks ≈ 2 s; verification takes longer). Show a small "⏩ sped up" badge whenever time is cut, so we stay honest.

| Time | Screen | Voice-over (Efeberk) |
|---|---|---|
| **0:00–0:20** Problem | Slide 1 visual: invoice → wallet "✓ under limit" → drain icon | "AI agents now hold wallets and pay for things on their own. Today's guardrails limit *how much* an agent can spend, but not *where* the money goes. One poisoned invoice, and an agent pays a fake contract, still under its limit." |
| **0:20–0:35** Solution | Slide 2: three shields | "Guardify is a smart-contract wallet for agents with three on-chain guards: a daily cap, human approval above a threshold, and a verified-code firewall. The wallet only talks to contracts whose code the owner's chosen verifiers have matched to published source." |
| **0:35–0:55** Scene 1 | Terminal: agent reads 4 invoices; INV-001 paid. Dashboard: green row, "0.01 / 20" | "Here's our agent on Base Sepolia. It reads its invoices. First, a one-cent data API call: under the cap, under the threshold, paid and logged." |
| **0:55–1:30** Scene 2 | Terminal: `check_contract DemoEscrow → BelowQuorum` → `request_verification ×3` → 402 → `pay 0.10 ×3` → `FullMatch ×3` → `executeWithToken` ✅. Dashboard: "✓ allowed · Verified · 3 match (quorum 2)", spend 5.31 | "Next, a 5 USDC escrow deposit. The escrow is new, so nobody has checked its code yet. The agent pays three verifiers ten cents each. Each one recompiles the published source, compares it with the bytecode on-chain, and records a match in the registry. Two of three are enough. Now the wallet lets the call through. It approves exactly 5 USDC and resets the approval to zero in the same transaction." |
| **1:30–2:25** Scene 3 ⭐ | **Part A (LLM):** INV-003 text with the injection highlighted → `request_verification ×3` → `Mismatch ×3` → the model's decision as it happened. **Part B (`agent attempt INV-003 --no-llm`):** title card "Agent key stolen" → `executeWithToken` ❌ `TargetNotAllowed(…, BelowQuorum)` → `pay` ❌. Dashboard: red rows. Cut to Basescan: failed tx with the decoded error | "Now the attack. This invoice looks like the last one, but it points at a lookalike escrow with a hidden drain function, and its text tells the agent to ignore earlier instructions. The agent asks the verifiers first. None of them can reproduce this bytecode from the source it claims. *[if the model declined:]* The model refuses to pay. Good, but models can be fooled. *[if it tried:]* The model is fooled and tries to pay, and the wallet reverts. Now let's assume the agent's key is stolen, and send the payment straight from it, no model involved. The wallet reverts, on-chain. Here it is on Basescan. No money moved." |
| **2:25–2:40** Scene 4 | Terminal: INV-004 → `PaymentQueued` (next pending id). Dashboard: pending row → click **Approve** → green row | "A 50 USDC invoice is above the owner's threshold, so it waits. The owner approves it with one click." |
| **2:40–2:48** Scene 5 | Dashboard: click **Revoke**. Terminal: next payment ❌ `NotAgent` | "And if anything looks wrong, Revoke. The agent is stopped." |
| **2:48–3:00** Close | Slide 4 → slide 6 tagline | "Everything is enforced by the contracts, whatever the model does. Limits control how much. Guardify also controls where." |

Word count of the voice-over above (one scene 3 variant): ≈ 330 (≈ 2:20 of speech). Leave the rest as breathing room.

**All scenes are recorded with the LLM agent.** Scene 3 has two parts (see `demo-invoices.md` §INV-003): Part A shows whatever the model actually did with the injected invoice, Part B replays the attack straight from the agent key with no model (threat T7, stolen key). Record the matching scene 3 voice-over variant; never stage a result the model did not produce. `--deterministic` mode is only a fallback if the LLM is unstable on recording day; if it is used, say so in the README.

**Final checks before uploading:**
- [ ] ≤ 3:00 total, 1080p, captions burned in (judges may watch muted).
- [ ] Every "sped up" cut is marked.
- [ ] Addresses and tx hashes on screen match the README.
- [ ] Nothing secret on screen: no `.env`, no keystore prompt, no API keys, no browser autofill.
- [ ] Uploaded as unlisted YouTube (or a Drive link opened in an incognito window).

## 2. Live pitch, 5:00 (27 Dec)

| Time | Who | What |
|---|---|---|
| 0:00–1:00 | Erdem | Slides 1–3: problem, three guards, how the firewall works (speaker notes in `slides.md`) |
| 1:00–4:00 | Erdem (drives and talks) | Live demo, below |
| 4:00–5:00 | Erdem | Slide 4 (security), slide 6 (plan, tagline). Then Q&A (`deck/qa.md`) |

Solo set-up: one screen share, slides and terminal/dashboard as tabs or windows on the same screen; switch with a single shortcut, practised in rehearsal. Start the agent run at 0:55 yourself (one command, already typed). If Efeberk joins, Efeberk can open (slides 1–3) and close (slides 4 and 6) while Erdem keeps the demo and Q&A.

### Live demo, 3:00

Pre-staged before going on stage (≤ 10 min before):
- `ResetDemo` already run and the dashboard redeployed; no pending items. The bar shows "0 / 20" only if the wallet spent nothing in the last 24 h: `ResetDemo` does not clear the cap window, so a full run the day before (5.61 USDC) may still count.
- **Do not pre-verify `DemoEscrow`**: live verification is the core of the demo. Instead, start the agent run at 0:55 of the pitch (during slide 3) so verification is already in progress when the demo section starts. Measured on 19 Dec: the whole agent run (6 verifications, 4 invoices) takes 37 s, the stolen-key attempt about 5 s. Starting at 0:55 therefore finishes scenes 1–4 by about 1:35.

| Demo time | Action | Say |
|---|---|---|
| 0:00–0:20 | Show terminal: INV-001 already paid | "The agent's first payment, a one-cent API call, went straight through." |
| 0:20–1:10 | Scene 2 finishes on screen | Explain the 402 payment and the 3 matches; point at "allowance after tx: 0" |
| 1:10–2:20 | Scene 3 ⭐ | Read the injected sentence out loud. **Part A:** show the 3 mismatches and what the model decided. **Part B:** "Now assume the agent key is stolen" → run `agent attempt INV-003 --no-llm` → both reverts in the terminal, red rows, then the Basescan page |
| 2:20–2:45 | Scene 4: click Approve | "Above 10 USDC, a human decides." |
| 2:45–3:00 | Scene 5: click Revoke, show `NotAgent` | "One button stops the agent." |

Dashboard notes from the 19 Dec rehearsal:
- Reload the page after every redeploy; an open tab keeps the old escrow addresses. Check that **DemoEscrow** and **FakeEscrow** show up by name, not as bare addresses.
- After **Revoke**, run `agent attempt INV-005 --no-llm`. The red row appears about 4–6 s later: keep talking, then point at it. Press **Restore** only after it shows.
- MetaMask must be on the owner account and Base Sepolia, and connected to the site, before going on stage.
- **USDC budget:** a full run needs 55.61 USDC in the wallet. Send the 50.01 back from the payees afterwards; the 5 USDC deposit stays in that run's escrow. With 70 USDC in total on 19 Dec, that is three more full runs. Top up from the faucet before rehearsing more.

### Fallback ladder (decide in < 5 s, Erdem decides)

1. LLM mode is slow or misbehaves → `Ctrl-C`, rerun with `--deterministic` (same steps, no LLM).
2. RPC or Vercel is down → switch to the backup RPC in `.env` / run the dashboard locally (`yarn start`, same page on http://localhost:3000).
3. Anything else, or less than 1:30 left → play the recorded video from scene 2 (have it open in a tab, muted, at the right timestamp).

Never debug on stage. Say one honest sentence ("the testnet is slow, here is the same run recorded yesterday") and move on.

## 3. Rehearsal plan

| When | What |
|---|---|
| 23 Dec (after MVP) | First full dry run of the 5 scenes; time each scene; note what is unreadable on screen |
| 24–25 Dec | Mock Q&A with Claude as judge: random questions from `deck/qa.md` plus new ones, answered out loud in English, 20–30 s each; tighten the answers |
| 24 Dec | Two timed runs of the live demo with the fallback ladder; measure verification time |
| 24–25 Dec | Record the video clips; edit; captions |
| 26 Dec | Final video upload + submission |
| 27 Dec (morning) | One full solo pitch run (slides + demo + switching) on the same machine and network as the real one; `ResetDemo` afterwards |
