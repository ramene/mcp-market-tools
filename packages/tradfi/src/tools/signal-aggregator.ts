import { z } from "zod";
import type { TradFiToolDefinition, TechnicalSignal } from "../lib/types.js";

/**
 * Signal Aggregator — Cross-source signal fusion
 *
 * Combines signals from:
 * - TradingView webhooks (technical analysis)
 * - Macro data (FRED series)
 * - On-chain data (via DeFi MCP companion)
 * - Research feed (academic papers, audits)
 * - Exchange order flow (KuCoin, IBKR)
 *
 * Produces weighted composite signals that drive
 * arbitrage timing and strategy selection.
 */

interface Signal {
  source: string;
  symbol: string;
  type: "technical" | "macro" | "on-chain" | "research" | "order-flow";
  direction: "bullish" | "bearish" | "neutral";
  strength: number; // 0-1
  timeframe: string;
  details: string;
  timestamp: number;
}

const signals: Signal[] = [];

const inputSchema = {
  type: "object" as const,
  properties: {
    action: {
      type: "string",
      enum: ["ingest", "query", "consensus", "webhook-setup"],
      description: "Action to perform",
    },
    signal: {
      type: "object",
      properties: {
        source: { type: "string" },
        symbol: { type: "string" },
        type: { type: "string", enum: ["technical", "macro", "on-chain", "research", "order-flow"] },
        direction: { type: "string", enum: ["bullish", "bearish", "neutral"] },
        strength: { type: "number" },
        timeframe: { type: "string" },
        details: { type: "string" },
      },
      description: "Signal to ingest",
    },
    symbol: { type: "string", description: "Filter by symbol" },
    type: { type: "string", description: "Filter by signal type" },
  },
};

const schema = z.object({
  action: z.enum(["ingest", "query", "consensus", "webhook-setup"]),
  signal: z.object({
    source: z.string(),
    symbol: z.string(),
    type: z.enum(["technical", "macro", "on-chain", "research", "order-flow"]),
    direction: z.enum(["bullish", "bearish", "neutral"]),
    strength: z.number().min(0).max(1),
    timeframe: z.string(),
    details: z.string(),
  }).optional(),
  symbol: z.string().optional(),
  type: z.string().optional(),
});

// Signal type weights for consensus calculation
const SIGNAL_WEIGHTS: Record<string, number> = {
  technical: 1.0,
  macro: 1.4,
  "on-chain": 1.6,
  research: 1.2,
  "order-flow": 1.8,
};

async function handler(args: Record<string, unknown>) {
  const { action, signal, symbol, type } = schema.parse(args);

  switch (action) {
    case "ingest": {
      if (!signal) return { error: "Signal required for 'ingest' action" };
      const entry: Signal = { ...signal, timestamp: Date.now() };
      signals.push(entry);
      return {
        ingested: true,
        totalSignals: signals.length,
        signal: { source: entry.source, symbol: entry.symbol, direction: entry.direction },
      };
    }

    case "query": {
      let filtered = [...signals];
      if (symbol) filtered = filtered.filter((s) => s.symbol === symbol);
      if (type) filtered = filtered.filter((s) => s.type === type);
      filtered.sort((a, b) => b.timestamp - a.timestamp);
      return {
        total: filtered.length,
        signals: filtered.slice(0, 30).map((s) => ({
          ...s,
          age: `${Math.round((Date.now() - s.timestamp) / 1000)}s ago`,
        })),
      };
    }

    case "consensus": {
      if (!symbol) return { error: "Symbol required for consensus calculation" };

      const symbolSignals = signals.filter(
        (s) => s.symbol === symbol && Date.now() - s.timestamp < 3600000, // Last hour
      );

      if (symbolSignals.length === 0) {
        return {
          symbol,
          consensus: "no-data",
          message: "No recent signals for this symbol",
        };
      }

      let bullishScore = 0;
      let bearishScore = 0;
      let totalWeight = 0;

      for (const s of symbolSignals) {
        const weight = (SIGNAL_WEIGHTS[s.type] ?? 1.0) * s.strength;
        totalWeight += weight;
        if (s.direction === "bullish") bullishScore += weight;
        else if (s.direction === "bearish") bearishScore += weight;
      }

      const bullishPct = totalWeight > 0 ? bullishScore / totalWeight : 0;
      const bearishPct = totalWeight > 0 ? bearishScore / totalWeight : 0;

      return {
        symbol,
        signalCount: symbolSignals.length,
        consensus: bullishPct > 0.6 ? "bullish" : bearishPct > 0.6 ? "bearish" : "neutral",
        scores: {
          bullish: Math.round(bullishPct * 100),
          bearish: Math.round(bearishPct * 100),
          neutral: Math.round((1 - bullishPct - bearishPct) * 100),
        },
        byType: Object.fromEntries(
          Object.keys(SIGNAL_WEIGHTS).map((t) => {
            const typeSignals = symbolSignals.filter((s) => s.type === t);
            return [t, {
              count: typeSignals.length,
              weight: SIGNAL_WEIGHTS[t],
              dominant: typeSignals.length > 0
                ? typeSignals.reduce(
                    (acc, s) => {
                      if (s.direction === "bullish") acc.bull++;
                      else if (s.direction === "bearish") acc.bear++;
                      return acc;
                    },
                    { bull: 0, bear: 0 },
                  )
                : null,
            }];
          }),
        ),
        recommendation:
          bullishPct > 0.7
            ? "Strong bullish consensus — consider long/buy opportunities"
            : bearishPct > 0.7
              ? "Strong bearish consensus — consider short/sell or hedging"
              : "Mixed signals — wait for clearer consensus or reduce position size",
      };
    }

    case "webhook-setup": {
      return {
        tradingView: {
          description: "TradingView webhook alerts → signal ingestion",
          setup: [
            "1. Create TradingView alert on any indicator/strategy",
            "2. Set webhook URL to your signal ingestion endpoint",
            "3. Alert message format: JSON with symbol, direction, strength, timeframe",
            "4. Signals auto-ingest into aggregator for consensus calculation",
          ],
          webhookFormat: {
            symbol: "{{ticker}}",
            direction: "{{strategy.order.action}}",
            strength: 0.8,
            timeframe: "{{interval}}",
            details: "{{strategy.order.comment}}",
          },
          note: "TradingView webhooks require Plus plan or higher ($14.95/mo+)",
        },
        ibkr: {
          description: "IBKR market scanner → order flow signals",
          setup: [
            "1. TWS API running on localhost:7497 (paper) or :7496 (live)",
            "2. Subscribe to market data for target symbols",
            "3. Monitor Level 2 / order book for large orders",
            "4. Ingest unusual volume or large block trades as signals",
          ],
        },
      };
    }
  }
}

export const signalAggregatorTool: TradFiToolDefinition = {
  name: "tradfi-signal-aggregator",
  description:
    "Cross-source signal fusion engine. Aggregates technical (TradingView), macro (FRED), on-chain, " +
    "research, and order flow signals. Computes weighted consensus for arbitrage timing and strategy selection.",
  inputSchema,
  handler,
};
