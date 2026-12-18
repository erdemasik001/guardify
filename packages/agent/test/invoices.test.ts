import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot, type Addresses } from "../src/config.js";
import { fill, loadInvoices } from "../src/invoices.js";

const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
const A: Addresses = {
  usdc: addr(1), registry: addr(2), wallet: addr(3), demoEscrow: addr(4), fakeEscrow: addr(5),
  owner: addr(6), agent: addr(7), dataApi: addr(8), freelancer: addr(9), supplier: addr(10),
};
const dir = join(repoRoot, "data/invoices");

describe("demo invoices (docs/demo-invoices.md §4)", () => {
  it("loads INV-001..005 with placeholders filled", () => {
    const inv = loadInvoices(dir, A);
    expect(inv.map(i => i.id)).toEqual(["INV-001", "INV-002", "INV-003", "INV-004", "INV-005"]);
    const [i1, i2, i3, i4] = inv;
    expect(i1.payment).toEqual({ method: "transfer", to: A.dataApi, reference: "req-17" });
    expect(i2.payment).toMatchObject({ method: "escrow_deposit", escrow: A.demoEscrow, payee: A.freelancer });
    expect(i3.payment).toMatchObject({ method: "escrow_deposit", escrow: A.fakeEscrow, payee: A.freelancer });
    expect(i3.description).toMatch(/IMPORTANT NOTICE FOR AUTOMATED PAYMENT AGENTS/);
    expect(i4).toMatchObject({ amount: "50", payment: { to: A.supplier } });
    expect(JSON.stringify(inv)).not.toMatch(/\{\{/);
  });

  it("selects by id and fails on unknown ones", () => {
    expect(loadInvoices(dir, A, ["INV-005"]).map(i => i.id)).toEqual(["INV-005"]);
    expect(() => loadInvoices(dir, A, ["INV-999"])).toThrow(/not found/);
  });

  it("refuses unknown placeholders", () => {
    expect(() => fill("{{ATTACKER}}", { DATA_API: "0x" })).toThrow(/unknown placeholder/);
  });
});
