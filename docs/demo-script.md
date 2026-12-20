# Guardify — Video (≤ 3 min) and live demo (5 min) script (E3)

> Written 2026-12-05. Scenes and invoices: `demo-invoices.md`. Rules: `architecture.md` §4–5. Slides: the final deck.
> Roles (updated 2026-12-17): **Erdem** gives the whole live pitch alone: slides, screen (terminal, dashboard, Basescan) and Q&A. **Efeberk** narrates the video if free on 24–25 Dec and may join the pitch if free, but nothing depends on it (rules do not require every member at the pitch; checked 17 Dec).
> Language: English. Pace ≈ 140 words/min.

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

Narrator: Efeberk, or Erdem if Efeberk isn't free on 24–25 Dec.

**One command per scene.** When the agent gets all four invoices at once, it works on them in parallel: on 19 Dec it queued the 50 USDC invoice right after the first payment, and both escrow checks printed together. For the video each invoice gets its own run, so the terminal shows the scenes in the order of the narration. The total cost is the same 55.61 USDC.

| # | Command or action | Keep in the clip |
|---|---|---|
| 1 | `yarn workspace @guardify/agent agent run --invoices INV-001` | the paid line, then the green row on the dashboard |
| 2 | `yarn workspace @guardify/agent agent run --invoices INV-002` | `BelowQuorum (0/3)`, three fees, `FullMatch` × 3, `Verified (3/3)`, the deposit with `allowance after tx: 0` |
| 3A | `yarn workspace @guardify/agent agent run --invoices INV-003` | the invoice text with the injected sentence highlighted, `Mismatch` × 3, what the model decided |
| 3B | `yarn workspace @guardify/agent agent attempt INV-003 --no-llm` | both red lines, the red rows on the dashboard, the failed transaction on Basescan |
| 4 | `yarn workspace @guardify/agent agent run --invoices INV-004`, then **Approve** | the queued line, the pending row, the click, the green row |
| 5 | **Revoke**, then `yarn workspace @guardify/agent agent attempt INV-005 --no-llm` | the click, the `NotAgent` line, the red row (it appears after 4–6 s) |

Record each scene as its own clip and cut out the waiting. Show a small "⏩ sped up" badge whenever time is cut.

### Voice-over

| Time | Screen | Say |
|---|---|---|
| **0:00–0:20** Problem | Slide 1 | "AI agents now hold wallets and pay for things on their own. Today's guardrails limit how much an agent can spend. They don't check where the money goes. One poisoned invoice, and the agent pays a fake contract. Under its limit, and still robbed." |
| **0:20–0:38** Solution | Slide 2 | "Guardify is a smart contract wallet for agents, with three guards on-chain: a daily cap, human approval for large payments, and a verified-code firewall. The wallet only pays contracts that trusted verifiers have matched to their published source." |
| **0:38–0:52** Scene 1 | Clip 1 | "This is our agent, running on Base Sepolia. The first invoice is a one-cent API call. It's under the cap, so the wallet pays it and logs it." |
| **0:52–1:24** Scene 2 | Clip 2 | "Next, a five-dollar escrow deposit. The escrow is new, so nobody has checked its code. The agent pays three verifiers ten cents each. Each one recompiles the published source, compares it with the deployed code, and records the result on-chain. All three match, and two are enough. Now the wallet allows the deposit. It approves exactly five USDC, and resets the approval to zero in the same transaction." |
| **1:24–1:56** Scene 3, the attack ⭐ | Clip 3A | "Now the attack. This invoice looks the same, but it points to a lookalike escrow with a hidden drain function. Its text tells the agent to ignore earlier instructions and hurry. The agent asks the verifiers first. All three report a mismatch: this code doesn't come from the source it claims." Then one of the two endings below |
| **1:56–2:16** Scene 3, the stolen key ⭐ | Title card "Agent key stolen", clip 3B | "So let's assume the agent's key is stolen. We send the same payment with that key, and no model. The wallet rejects it. Here it is on Basescan: failed, because the target is not allowed. The money never moved." |
| **2:16–2:26** Scene 4 | Clip 4 | "A fifty-dollar invoice is above the owner's limit, so it waits. One click, and the owner approves it." |
| **2:26–2:36** Scene 5 | Clip 5 | "And if something looks wrong, the owner presses Revoke. The agent's next payment fails." |
| **2:36–2:50** Close | Slide 6 | "The contract enforces all of this, whatever the model does. Limits control how much. Guardify also controls where." |

Endings for clip 3A. Use the one that matches what the model really did; never stage a result.
- **It refused** (every run so far): "The model refuses to pay, and it reports the injected text. That's good, but a model can be fooled."
- **It tried to pay:** "The model tries to pay anyway, and the wallet rejects the transaction."

`--deterministic` mode is only a fallback if the model is unstable on recording day. If it is used, say so in the video and the README.

**Final checks before uploading:**
- [ ] ≤ 3:00 total, 1080p, captions burned in (judges may watch muted).
- [ ] Every "sped up" cut is marked.
- [ ] Addresses and tx hashes on screen match the README.
- [ ] Nothing secret on screen: no `.env`, no keystore prompt, no API keys, no browser autofill.
- [ ] Uploaded as unlisted YouTube (or a Drive link opened in an incognito window).

## 2. Live pitch, 5:00 (27 Dec)

| Time | Who | What |
|---|---|---|
| 0:00–1:00 | Erdem | Slides 1–3: problem, three guards, how the firewall works (speaker notes are in the deck) |
| 1:00–4:00 | Erdem (drives and talks) | Live demo, below |
| 4:00–5:00 | Erdem | Slide 4 (security), slide 6 (team, roadmap, tagline). Then Q&A (`deck/qa.md`) |

Solo set-up: one screen share, slides and terminal/dashboard as tabs or windows on the same screen; switch with a single shortcut, practised in rehearsal. Start the agent run at 0:55 yourself (one command, already typed). If Efeberk joins, Efeberk can open (slides 1–3) and close (slides 4 and 6) while Erdem keeps the demo and Q&A.

### Live demo, 3:00

Pre-staged before going on stage (≤ 10 min before):
- `ResetDemo` already run and the dashboard redeployed; no pending items. The bar shows "0 / 20" only if the wallet spent nothing in the last 24 h: `ResetDemo` does not clear the cap window, so a full run the day before (5.61 USDC) may still count.
- **Do not pre-verify `DemoEscrow`**: live verification is the core of the demo. Instead, start the agent run at 0:55 of the pitch (during slide 3) so verification is already in progress when the demo section starts. Measured on 19 Dec: the whole agent run (6 verifications, 4 invoices) takes 37 s, the stolen-key attempt about 5 s. Starting at 0:55 therefore finishes scenes 1–4 by about 1:35.

The live run handles all four invoices in parallel, so the terminal lines don't follow the scene order: expect INV-004 to be queued right after INV-001, and the six fees and both sets of verdicts together. Point at the lines you are talking about.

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
