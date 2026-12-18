import type { Account } from "viem";
import { AgentChain } from "./chain.js";
import type { AgentConfig } from "./config.js";
import { makeTools, type Reporter, type ToolContext } from "./tools.js";

export async function openSession(config: AgentConfig, account: Account, report: Reporter, invoiceIds?: string[]) {
  const chain = new AgentChain(config.chainId, config.rpcUrl, account);
  const ctx: ToolContext = {
    config,
    chain,
    report,
    invoiceIds,
    startBlock: await chain.pub.getBlockNumber(),
    sent: [],
    outcomes: new Map(),
  };
  return { ctx, tools: makeTools(ctx) };
}
