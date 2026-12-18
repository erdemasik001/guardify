import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot, type Addresses, type AgentConfig } from "../src/config.js";
import type { AgentChain } from "../src/chain.js";
import { makeTools, ToolFailure, type ToolContext } from "../src/tools.js";

const addr = (n: number) => `0x${n.toString(16).padStart(40, "0")}` as `0x${string}`;
const A: Addresses = {
  usdc: addr(1), registry: addr(2), wallet: addr(3), demoEscrow: addr(4), fakeEscrow: addr(5),
  owner: addr(6), agent: addr(7), dataApi: addr(8), freelancer: addr(9), supplier: addr(10),
};

/** A chain that fails the test if anything is sent or read. */
const noChain = new Proxy({}, { get: () => { throw new Error("chain must not be used"); } }) as AgentChain;

function tools() {
  const config: AgentConfig = {
    chainId: 31337, rpcUrl: "http://unused", addresses: A, verifierUrls: [],
    invoicesDir: join(repoRoot, "data/invoices"), sourcesDir: join(repoRoot, "data/sources"),
  };
  const ctx: ToolContext = { config, chain: noChain, report: { step() {} }, startBlock: 0n, sent: [], outcomes: new Map() };
  return makeTools(ctx);
}

describe("tool input checks happen before any transaction", () => {
  const t = tools();
  const pay = { invoiceId: "INV-001", to: A.dataApi, amount: "0.01", token: "USDC" as const, reference: "req-17" };

  it.each([
    ["a bad address", { ...pay, to: "0x1234" }, "invalid_address"],
    ["7 decimals", { ...pay, amount: "0.0000001" }, "invalid_amount"],
    ["a negative amount", { ...pay, amount: "-1" }, "invalid_amount"],
    ["an empty reference", { ...pay, reference: "" }, "invalid_reference"],
    ["an unknown invoice", { ...pay, invoiceId: "INV-404" }, "unknown_invoice"],
  ])("pay with %s → %s", async (_, input, code) => {
    await expect(t.pay(input)).rejects.toMatchObject({ code });
  });

  it("escrow_deposit and check_contract validate addresses too", async () => {
    await expect(
      t.escrow_deposit({ invoiceId: "INV-002", escrow: "nope", payee: A.freelancer, amount: "5", token: "USDC" }),
    ).rejects.toBeInstanceOf(ToolFailure);
    await expect(t.check_contract({ address: "0xabc" })).rejects.toMatchObject({ code: "invalid_address" });
    await expect(t.request_verification({ address: "0xabc" })).rejects.toMatchObject({ code: "invalid_address" });
  });

  it("request_verification without an advertised source is an error, not a payment", async () => {
    await expect(t.request_verification({ address: A.supplier })).rejects.toMatchObject({ code: "no_published_source" });
  });
});
