import { z } from "zod";
import { getBudgetManager } from "../lib/budget.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const inputSchema = {
  type: "object" as const,
  properties: {
    action: {
      type: "string",
      enum: ["status", "check"],
      description: "Action: 'status' to view budget, 'check' to validate a spend amount",
    },
    amount: {
      type: "string",
      description: "USD amount to check (e.g. '5.00'). Required for 'check' action.",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain for budget check. Defaults to base-mainnet.",
    },
  },
};

const schema = z.object({
  action: z.enum(["status", "check"]).default("status"),
  amount: z.string().optional(),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

async function handler(args: Record<string, unknown>) {
  const { action, amount, chain } = schema.parse(args);
  const budget = getBudgetManager();

  if (action === "status") {
    return budget.getStatus();
  }

  if (action === "check") {
    if (!amount) {
      return { error: "Amount required for 'check' action" };
    }
    const usdAmount = BigInt(Math.round(parseFloat(amount) * 1_000_000));
    const result = budget.check(usdAmount, chain as ChainName);
    return {
      ...result,
      remainingSession: result.remainingSession.toString(),
      remainingDay: result.remainingDay.toString(),
      requestedAmount: amount,
      chain,
    };
  }

  return { error: `Unknown action: ${action}` };
}

export const budgetGateTool: DefiToolDefinition = {
  name: "defi-budget-status",
  description:
    "Check transaction budget status or validate if a spend amount is within limits. Prevents unbounded on-chain spending.",
  inputSchema,
  handler,
};
