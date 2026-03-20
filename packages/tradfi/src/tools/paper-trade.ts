import { z } from "zod";
import { getTradFiBudgetManager } from "../lib/budget.js";
import type { TradFiToolDefinition, ExchangeId, Order, OrderSide, OrderType } from "../lib/types.js";

/**
 * Paper Trading — Simulated execution for strategy validation
 *
 * Supports IBKR paper trading and KuCoin sandbox.
 * Every strategy MUST prove itself on paper before going live.
 * This is how autoresearch evaluates candidate skills.
 */

// In-memory paper trading book
const paperOrders: Order[] = [];
const paperPositions = new Map<string, { quantity: number; avgCost: number }>();
let orderIdCounter = 0;

const inputSchema = {
  type: "object" as const,
  properties: {
    action: {
      type: "string",
      enum: ["trade", "positions", "orders", "pnl", "reset"],
      description: "Action to perform",
    },
    symbol: { type: "string", description: "Ticker symbol" },
    side: { type: "string", enum: ["buy", "sell"], description: "Trade direction" },
    quantity: { type: "number", description: "Number of units" },
    price: { type: "number", description: "Limit price. Market order if omitted." },
    exchange: {
      type: "string",
      enum: ["ibkr-paper", "kucoin-sandbox"],
      description: "Paper exchange. Default: ibkr-paper.",
    },
  },
};

const schema = z.object({
  action: z.enum(["trade", "positions", "orders", "pnl", "reset"]),
  symbol: z.string().optional(),
  side: z.enum(["buy", "sell"]).optional(),
  quantity: z.number().positive().optional(),
  price: z.number().positive().optional(),
  exchange: z.enum(["ibkr-paper", "kucoin-sandbox"] as [string, ...string[]]).default("ibkr-paper"),
});

async function handler(args: Record<string, unknown>) {
  const { action, symbol, side, quantity, price, exchange } = schema.parse(args);
  const exchangeId = exchange as ExchangeId;
  const budget = getTradFiBudgetManager();

  switch (action) {
    case "trade": {
      if (!symbol || !side || !quantity) {
        return { error: "symbol, side, and quantity required for 'trade' action" };
      }

      const tradeValue = (price ?? 100) * quantity; // Estimate if no price
      const budgetCheck = budget.check(tradeValue, exchangeId);

      if (!budgetCheck.allowed) {
        return { error: `Budget rejected: ${budgetCheck.reason}` };
      }

      const order: Order = {
        id: `paper-${++orderIdCounter}`,
        exchange: exchangeId,
        symbol,
        side: side as OrderSide,
        type: price ? "limit" : "market",
        quantity,
        price,
        status: "filled", // Paper trades fill immediately
        filledQuantity: quantity,
        avgFillPrice: price ?? 100, // Placeholder — real price from feed
        timestamp: Date.now(),
        paper: true,
      };

      paperOrders.push(order);

      // Update paper positions
      const existing = paperPositions.get(symbol) ?? { quantity: 0, avgCost: 0 };
      if (side === "buy") {
        const totalCost = existing.quantity * existing.avgCost + quantity * order.avgFillPrice;
        const totalQty = existing.quantity + quantity;
        existing.avgCost = totalQty > 0 ? totalCost / totalQty : 0;
        existing.quantity = totalQty;
      } else {
        existing.quantity -= quantity;
        if (existing.quantity <= 0) {
          paperPositions.delete(symbol);
        }
      }
      if (existing.quantity > 0) {
        paperPositions.set(symbol, existing);
      }

      // Record in budget tracker
      budget.record({
        orderId: order.id,
        exchange: exchangeId,
        symbol,
        side: side as OrderSide,
        amount: tradeValue,
        timestamp: Date.now(),
        paper: true,
      });

      return {
        order,
        budgetRemaining: {
          session: `$${budgetCheck.remainingSession.toFixed(2)}`,
          day: `$${budgetCheck.remainingDay.toFixed(2)}`,
        },
      };
    }

    case "positions": {
      const positions = [...paperPositions.entries()].map(([sym, pos]) => ({
        symbol: sym,
        quantity: pos.quantity,
        avgCost: pos.avgCost,
        marketValue: pos.quantity * pos.avgCost, // Would use live price in production
        paper: true,
      }));
      return { positions, exchange: exchangeId };
    }

    case "orders": {
      const recentOrders = paperOrders
        .filter((o) => o.exchange === exchangeId)
        .slice(-20);
      return { orders: recentOrders, total: paperOrders.length };
    }

    case "pnl": {
      const trades = paperOrders.filter((o) => o.exchange === exchangeId);
      const totalBought = trades
        .filter((o) => o.side === "buy")
        .reduce((sum, o) => sum + o.filledQuantity * o.avgFillPrice, 0);
      const totalSold = trades
        .filter((o) => o.side === "sell")
        .reduce((sum, o) => sum + o.filledQuantity * o.avgFillPrice, 0);

      const openPositionValue = [...paperPositions.values()].reduce(
        (sum, p) => sum + p.quantity * p.avgCost,
        0,
      );

      return {
        exchange: exchangeId,
        totalBought: `$${totalBought.toFixed(2)}`,
        totalSold: `$${totalSold.toFixed(2)}`,
        openPositionValue: `$${openPositionValue.toFixed(2)}`,
        realizedPnl: `$${(totalSold - totalBought + openPositionValue).toFixed(2)}`,
        tradeCount: trades.length,
        paper: true,
      };
    }

    case "reset": {
      paperOrders.length = 0;
      paperPositions.clear();
      orderIdCounter = 0;
      return { reset: true, message: "Paper trading book cleared" };
    }
  }
}

export const paperTradeTool: TradFiToolDefinition = {
  name: "tradfi-paper-trade",
  description:
    "Paper trading simulator for strategy validation. Supports IBKR paper and KuCoin sandbox. " +
    "Every strategy must prove itself on paper before going live. Budget-gated even in paper mode.",
  inputSchema,
  handler,
};
