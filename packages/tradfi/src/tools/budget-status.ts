import { z } from "zod";
import { getTradFiBudgetManager } from "../lib/budget.js";
import type { TradFiToolDefinition, ExchangeId } from "../lib/types.js";

const EXCHANGES: string[] = [
  "ibkr", "ibkr-paper", "kucoin", "kucoin-sandbox", "tradingview",
];

const inputSchema = {
  type: "object" as const,
  properties: {
    action: {
      type: "string",
      enum: ["status", "check"],
      description: "Action: 'status' to view budget, 'check' to validate a trade amount",
    },
    amount: {
      type: "number",
      description: "USD amount to check (for 'check' action)",
    },
    exchange: {
      type: "string",
      enum: EXCHANGES,
      description: "Exchange for budget check. Default: ibkr-paper.",
    },
  },
};

const schema = z.object({
  action: z.enum(["status", "check"]).default("status"),
  amount: z.number().optional(),
  exchange: z.enum(EXCHANGES as [string, ...string[]]).default("ibkr-paper"),
});

async function handler(args: Record<string, unknown>) {
  const { action, amount, exchange } = schema.parse(args);
  const budget = getTradFiBudgetManager();

  if (action === "status") {
    return budget.getStatus();
  }

  if (action === "check") {
    if (!amount) return { error: "Amount required for 'check' action" };
    return budget.check(amount, exchange as ExchangeId);
  }

  return { error: `Unknown action: ${action}` };
}

export const budgetStatusTool: TradFiToolDefinition = {
  name: "tradfi-budget-status",
  description:
    "Check TradFi trading budget status or validate if a trade amount is within limits. " +
    "Defaults to paper trading mode for safety.",
  inputSchema,
  handler,
};
