import { NextRequest } from "next/server";
import { type Address } from "viem";
import {
  REASONS,
  buildContracts,
  buildRows,
  calledTargets,
  decodeLogs,
  lastAgentSet,
  queuedPayments,
} from "~~/utils/guardify/activity";
import { RESET_BLOCK, WALLET, labelOf, walletAbi } from "~~/utils/guardify/config";
import { IS_FORK, getHistory, liveClient } from "~~/utils/guardify/sources";

// On Vercel the CDN shares one answer between all visitors, so the explorer's rate limit (3 calls/s) does not depend on
// how many people have the page open. An older answer is served at once and refreshed in the background, so an open page
// is a poll behind at most, and the first visitor after a quiet hour sees the fresh rows on the second poll.
const SHARED_CACHE = "public, max-age=0, s-maxage=2, stale-while-revalidate=3600";

/**
 * GET /api/activity?view=reset|all
 *
 * The dashboard's history: activity rows (executed, queued, blocked), contracts with their verifier verdicts and the
 * wallet's current decision for each, queued payment ids, and the last agent set. Live state (agent, cap, balances,
 * pending status) is read by the page itself.
 */
export async function GET(request: NextRequest) {
  const view = request.nextUrl.searchParams.get("view") === "all" ? "all" : "reset";
  try {
    const history = await getHistory();
    const events = decodeLogs(history.logs);
    const since = view === "all" ? 0n : RESET_BLOCK;

    const rows = buildRows(events, history.failed).filter(r => BigInt(r.block) >= since);

    const contracts = buildContracts(events);
    const known = new Set(contracts.map(c => c.subject.toLowerCase()));
    for (const t of calledTargets(events, history.failed)) {
      if (!known.has(t.toLowerCase())) {
        contracts.push({ subject: t, label: labelOf(t), codeHash: "0x", verdicts: [] });
        known.add(t.toLowerCase());
      }
    }
    const active = new Set(rows.map(r => r.tx));
    const shown = contracts.filter(
      c =>
        view === "all" ||
        c.verdicts.some(v => BigInt(v.block) >= since) ||
        labelOf(c.subject)?.match(/^(Demo|Fake)Escrow$/) ||
        c.verdicts.some(v => active.has(v.tx)),
    );
    const decisions = await Promise.all(
      shown.map(async c => {
        const [allowed, reason] = (await liveClient.readContract({
          address: WALLET,
          abi: walletAbi,
          functionName: "isAllowed",
          args: [c.subject as Address],
        })) as [boolean, number];
        return { ...c, allowed, reason: REASONS[reason] ?? String(reason) };
      }),
    );

    return Response.json(
      {
        view,
        since: since.toString(),
        source: history.source,
        fallback: history.fallback ?? null,
        head: history.head.toString(),
        forkBlock: history.forkBlock?.toString() ?? null,
        fork: IS_FORK,
        rows,
        contracts: decisions,
        queued: queuedPayments(events),
        lastAgentSet: lastAgentSet(events) ?? null,
      },
      { headers: { "Cache-Control": IS_FORK ? "no-store" : SHARED_CACHE } },
    );
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
