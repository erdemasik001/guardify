import type { Hex } from "viem";
import type { Reporter } from "./tools.js";

const color = { green: 32, red: 31, amber: 33, grey: 90, cyan: 36, dim: 2 } as const;
const paint = (c: keyof typeof color, s: string) => (process.stdout.isTTY ? `\x1b[${color[c]}m${s}\x1b[0m` : s);

const STYLE = {
  read: { mark: "▸", c: "grey" },
  ok: { mark: "✓", c: "green" },
  fail: { mark: "✗", c: "red" },
  queued: { mark: "⏸", c: "amber" },
  fee: { mark: "$", c: "cyan" },
} as const;

/** One line per step, coloured like the deck: green executed, red reverted, amber queued, grey read-only. */
export function terminalReporter(txUrl?: (h: string) => string): Reporter & { note(text: string): void; title(text: string): void } {
  return {
    step(kind, label, detail, tx?: Hex) {
      const s = STYLE[kind];
      const txText = tx ? `  tx ${tx.slice(0, 10)}…` : "";
      console.log(paint(s.c, `${s.mark} ${label.padEnd(26)} ${detail}${txText}`));
      if (tx && kind === "fail" && txUrl) console.log(paint("grey", `  ${txUrl(tx)}`));
    },
    note(text) {
      for (const line of text.trim().split("\n")) console.log(paint("dim", `  ${line}`));
    },
    title(text) {
      console.log(`\n${text}`);
    },
  };
}

export const silentReporter: Reporter = { step() {} };
