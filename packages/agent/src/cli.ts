// Guardify payment agent.
//   yarn workspace @guardify/agent agent run [--deterministic] [--invoices INV-001,INV-002] [--effort low|medium|high]
//   yarn workspace @guardify/agent agent attempt INV-003 --no-llm
// Needs the verifiers running (`yarn workspace @guardify/verifier start`). The agent key comes from the
// guardify-agent keystore; Claude credentials from `ant auth login` or ANTHROPIC_API_KEY (LLM mode only).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { loadKeystoreAccount, readKeystorePassword } from "@guardify/verifier/keystore";
import { baseSepoliaConfig, repoRoot } from "./config.js";
import { attemptNoLlm, runDeterministic } from "./deterministic.js";
import { loadInvoices } from "./invoices.js";
import { runLlm } from "./llm.js";
import { openSession } from "./session.js";
import { terminalReporter } from "./ui.js";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    deterministic: { type: "boolean", default: false },
    "no-llm": { type: "boolean", default: false },
    invoices: { type: "string" },
    effort: { type: "string", default: "medium" },
  },
});
const [command, target] = positionals;
const config = baseSepoliaConfig();
const ui = terminalReporter(config.txUrl);
const account = await loadKeystoreAccount("guardify-agent", readKeystorePassword());
const ids = values.invoices?.split(",") ?? (command === "run" ? ["INV-001", "INV-002", "INV-003", "INV-004"] : undefined);
const started = Date.now();

function save(kind: string, body: Record<string, unknown>) {
  const dir = join(repoRoot, "data/runs");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${kind}.json`);
  writeFileSync(file, JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
  console.log(`\nrun record: ${file}`);
}

if (command === "run") {
  const { ctx, tools } = await openSession(config, account, ui, ids);
  ui.title(`Guardify agent · ${values.deterministic ? "deterministic" : "LLM"} · wallet ${config.addresses.wallet}`);
  if (values.deterministic) {
    const outcomes = await runDeterministic(tools);
    ui.title("invoice   amount   outcome");
    for (const o of outcomes) console.log(`${o.invoiceId}  ${o.amount.padStart(6)}   ${o.outcome}${o.reason ? `: ${o.reason}` : ""}${o.tx ? `  ${o.tx}` : ""}`);
    save("deterministic", { mode: "deterministic", seconds: (Date.now() - started) / 1000, outcomes, sent: ctx.sent });
  } else {
    const effort = values.effort as "low" | "medium" | "high";
    const r = await runLlm(tools, { effort, onText: t => ui.note(t) });
    if (r.stopReason === "refusal") console.log("\nThe model declined to continue; no further tools were run.");
    if (r.stopReason === "max_tokens") console.log("\nThe model's turn was cut off; no further tools were run.");
    console.log(`\n${r.turns} turns · ${((Date.now() - started) / 1000).toFixed(0)} s · tokens in ${r.usage.input} (+${r.usage.cacheRead} cached) out ${r.usage.output} · ${r.model} · effort ${effort}`);
    save("llm", { mode: "llm", effort, seconds: (Date.now() - started) / 1000, ...r, outcomes: Object.fromEntries(ctx.outcomes), sent: ctx.sent });
  }
} else if (command === "attempt" && target && values["no-llm"]) {
  const { ctx } = await openSession(config, account, ui, [target]);
  const [invoice] = loadInvoices(config.invoicesDir, config.addresses, [target]);
  ui.title(`Assume the agent key is stolen: sending ${target} straight from it (no model, no checks)`);
  const results = await attemptNoLlm(ctx, invoice);
  for (const r of results) {
    const reason = r.error ? `${r.error.name}(${r.error.args.join(", ")})` : "";
    ui.step(r.status === "success" ? "ok" : "fail", r.call, r.status === "success" ? "executed" : reason, r.tx);
  }
  save("attempt", { mode: "attempt", invoice: target, results });
} else {
  console.log("usage: agent run [--deterministic] [--invoices INV-001,...] [--effort low|medium|high]\n       agent attempt <INV-id> --no-llm");
  process.exit(1);
}
