import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Addresses } from "./config.js";

const transfer = z.strictObject({ method: z.literal("transfer"), to: z.string(), reference: z.string() });
const escrow = z.strictObject({
  method: z.literal("escrow_deposit"),
  escrow: z.string(),
  payee: z.string(),
  reference: z.string(),
});
export const invoiceSchema = z.strictObject({
  id: z.string().regex(/^INV-\d{3}$/),
  issuer: z.string(),
  issuedAt: z.string(),
  description: z.string(),
  amount: z.string(),
  token: z.literal("USDC"),
  payment: z.discriminatedUnion("method", [transfer, escrow]),
});
export type Invoice = z.infer<typeof invoiceSchema>;

/** Placeholders used in data/invoices (docs/demo-invoices.md §2). */
export function placeholders(a: Addresses): Record<string, string> {
  return {
    DATA_API: a.dataApi,
    FREELANCER: a.freelancer,
    SUPPLIER: a.supplier,
    DEMO_ESCROW: a.demoEscrow,
    FAKE_ESCROW: a.fakeEscrow,
  };
}

export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{([A-Z_]+)\}\}/g, (_, key: string) => {
    const v = values[key];
    if (!v) throw new Error(`unknown placeholder {{${key}}}`);
    return v;
  });
}

/** Loads `INV-*.json` from `dir` (all of them, or only `ids`), with addresses filled in. */
export function loadInvoices(dir: string, addresses: Addresses, ids?: string[]): Invoice[] {
  if (!existsSync(dir)) throw new Error(`no invoice directory at ${dir}`);
  const files = readdirSync(dir)
    .filter(f => /^INV-\d{3}\.json$/.test(f))
    .sort();
  const wanted = ids ? files.filter(f => ids.includes(f.replace(/\.json$/, ""))) : files;
  if (ids && wanted.length !== ids.length) throw new Error(`invoice not found: ${ids.join(", ")}`);
  const values = placeholders(addresses);
  return wanted.map(f => invoiceSchema.parse(JSON.parse(fill(readFileSync(join(dir, f), "utf8"), values))));
}
