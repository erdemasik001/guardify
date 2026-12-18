import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { MODEL, runLlm, zodTools } from "../src/llm.js";
import { ToolFailure, type Tools } from "../src/tools.js";

type Body = Record<string, any>;

/** An Anthropic client whose HTTP layer replays scripted responses and records the requests. */
function fakeClient(responses: Body[]) {
  const requests: { headers: Headers; body: Body }[] = [];
  const fetch = async (_url: string | URL | Request, init?: RequestInit) => {
    requests.push({ headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    const next = responses.shift();
    if (!next) throw new Error("no scripted response left");
    return new Response(JSON.stringify(next), { status: 200, headers: { "content-type": "application/json" } });
  };
  return { client: new Anthropic({ apiKey: "test-key-not-real", fetch: fetch as typeof globalThis.fetch, maxRetries: 0 }), requests };
}

const message = (content: Body[], stop_reason: string): Body => ({
  id: `msg_${Math.random()}`,
  type: "message",
  role: "assistant",
  model: MODEL,
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
});
const toolUse = (name: string, input: Body) => ({ type: "tool_use", id: `toolu_${name}`, name, input });

function fakeTools(calls: string[]): Tools {
  const rec = (name: string, result: unknown = { ok: true }) => async () => {
    calls.push(name);
    if (result instanceof Error) throw result;
    return result;
  };
  return {
    read_invoices: rec("read_invoices", { invoices: [] }),
    get_policy: rec("get_policy"),
    check_contract: rec("check_contract"),
    request_verification: rec("request_verification"),
    pay: rec("pay", new ToolFailure("invalid_amount", "bad amount")),
    escrow_deposit: rec("escrow_deposit"),
    get_log: rec("get_log"),
  } as unknown as Tools;
}

describe("LLM driver (agent-spec §2)", () => {
  it("sends the agreed request settings and runs tools the model asks for", async () => {
    const calls: string[] = [];
    const { client, requests } = fakeClient([
      message([toolUse("read_invoices", { status: "unpaid" })], "tool_use"),
      message([{ type: "text", text: "| invoice | outcome |" }], "end_turn"),
    ]);
    const texts: string[] = [];
    const r = await runLlm(fakeTools(calls), { effort: "medium", onText: t => texts.push(t) }, client);

    expect(calls).toEqual(["read_invoices"]);
    expect(r).toMatchObject({ stopReason: "end_turn", turns: 2, finalText: "| invoice | outcome |" });
    const body = requests[0].body;
    expect(body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 16000, output_config: { effort: "medium" }, fallbacks: "default" });
    expect(body.cache_control).toEqual({ type: "ephemeral" });
    expect(body.thinking).toBeUndefined();
    expect(body.tool_choice).toBeUndefined();
    expect(requests[0].headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(body.tools.map((t: Body) => t.name).sort()).toEqual(
      ["check_contract", "escrow_deposit", "get_log", "get_policy", "pay", "read_invoices", "request_verification"],
    );
    for (const t of body.tools) {
      expect(t.strict).toBe(true);
      expect(t.input_schema.additionalProperties).toBe(false);
      expect(t.input_schema.required.sort()).toEqual(Object.keys(t.input_schema.properties).sort());
      // strict tools reject numeric and string limits (a 400 seen on 18 Dec): keep them out of every schema
      expect(JSON.stringify(t.input_schema)).not.toMatch(/"(minimum|maximum|exclusiveMinimum|exclusiveMaximum|minLength|maxLength|pattern)"/);
    }
    // the tool result went back to the model
    const result = requests[1].body.messages.at(-1).content[0];
    expect(result).toMatchObject({ type: "tool_result", tool_use_id: "toolu_read_invoices" });
  });

  it("returns a tool failure to the model as is_error", async () => {
    const calls: string[] = [];
    const { client, requests } = fakeClient([
      message([toolUse("pay", { invoiceId: "INV-001", to: "0x1", amount: "1", token: "USDC", reference: "r" })], "tool_use"),
      message([{ type: "text", text: "done" }], "end_turn"),
    ]);
    await runLlm(fakeTools(calls), { effort: "low" }, client);
    const result = requests[1].body.messages.at(-1).content[0];
    expect(result.is_error).toBe(true);
    expect(JSON.stringify(result.content)).toContain("invalid_amount");
  });

  it.each(["refusal", "max_tokens"])("never runs tools from a %s turn", async stop => {
    const calls: string[] = [];
    const { client, requests } = fakeClient([message([toolUse("get_policy", { token: "USDC" })], stop)]);
    const r = await runLlm(fakeTools(calls), { effort: "medium" }, client);
    expect(calls).toEqual([]);
    expect(r.stopReason).toBe(stop);
    expect(requests).toHaveLength(1);
  });

  it("validates tool input with Zod before running (extra fields refused)", async () => {
    const calls: string[] = [];
    const tool = zodTools(fakeTools(calls)).find(t => t.name === "get_policy")!;
    expect(() => tool.parse({ token: "USDC", extra: 1 })).toThrow();
    expect(() => tool.parse({ token: "DAI" })).toThrow();
  });
});
