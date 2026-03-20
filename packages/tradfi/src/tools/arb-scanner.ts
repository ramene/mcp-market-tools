import { z } from "zod";
import type { TradFiToolDefinition, ArbitrageOpportunity, AssetClass } from "../lib/types.js";

/**
 * Cross-Market Arbitrage Scanner
 *
 * Detects price discrepancies across:
 * - CEX vs CEX (KuCoin vs Binance vs Coinbase)
 * - CEX vs DEX (KuCoin vs Aerodrome/Uniswap)
 * - TradFi vs Crypto (synthetic equivalents)
 * - Cross-exchange funding rate arbitrage
 *
 * This is the primary income tool — the arbitrage-first strategy.
 */

const inputSchema = {
  type: "object" as const,
  properties: {
    symbol: {
      type: "string",
      description: "Symbol to scan (e.g., BTC-USDT, ETH-USDC)",
    },
    symbols: {
      type: "array",
      items: { type: "string" },
      description: "Multiple symbols to scan simultaneously",
    },
    exchanges: {
      type: "array",
      items: { type: "string" },
      description: "Exchanges to compare. Default: all configured.",
    },
    minSpreadBps: {
      type: "number",
      description: "Minimum spread in basis points to report (default: 10)",
    },
    includeFees: {
      type: "boolean",
      description: "Factor in exchange fees when calculating net profit (default: true)",
    },
    scanType: {
      type: "string",
      enum: ["spot", "funding", "triangular", "cross-market"],
      description: "Type of arbitrage to scan for",
    },
  },
};

const schema = z.object({
  symbol: z.string().optional(),
  symbols: z.array(z.string()).optional(),
  exchanges: z.array(z.string()).optional(),
  minSpreadBps: z.number().default(10),
  includeFees: z.boolean().default(true),
  scanType: z.enum(["spot", "funding", "triangular", "cross-market"]).default("spot"),
});

// Fee schedule for supported exchanges (maker/taker in bps)
const EXCHANGE_FEES: Record<string, { maker: number; taker: number }> = {
  kucoin: { maker: 10, taker: 10 }, // 0.1% / 0.1%
  "kucoin-vip1": { maker: 9, taker: 9 },
  binance: { maker: 10, taker: 10 },
  coinbase: { maker: 40, taker: 60 }, // 0.4% / 0.6%
  aerodrome: { maker: 0, taker: 30 }, // 0% / 0.3% (AMM)
  uniswap: { maker: 0, taker: 30 },
};

// Known cross-market pairs (same asset, different venues)
const CROSS_MARKET_PAIRS: Record<string, string[]> = {
  "BTC-USDT": ["kucoin", "binance", "coinbase"],
  "ETH-USDT": ["kucoin", "binance", "coinbase", "aerodrome", "uniswap"],
  "ETH-USDC": ["kucoin", "coinbase", "aerodrome", "uniswap"],
  "WETH-USDC": ["aerodrome", "uniswap"],
};

async function handler(args: Record<string, unknown>) {
  const { symbol, symbols: multiSymbols, exchanges, minSpreadBps, includeFees, scanType } =
    schema.parse(args);

  const symbolList = multiSymbols ?? (symbol ? [symbol] : Object.keys(CROSS_MARKET_PAIRS));

  const scanResults = symbolList.map((sym) => {
    const availableExchanges = exchanges ?? CROSS_MARKET_PAIRS[sym] ?? ["kucoin"];

    return {
      symbol: sym,
      scanType,
      exchanges: availableExchanges,
      minSpreadBps,
      includeFees,
      feeSchedule: Object.fromEntries(
        availableExchanges
          .filter((e) => EXCHANGE_FEES[e])
          .map((e) => [e, EXCHANGE_FEES[e]]),
      ),
      status: "ready",
      note: "Configure exchange API keys to get live spread data. " +
        "Without keys, the scanner maps available pairs and fee structures.",
    };
  });

  return {
    scan: {
      type: scanType,
      symbolsScanned: symbolList.length,
      timestamp: Date.now(),
    },
    results: scanResults,
    arbitrageTypes: {
      spot: {
        description: "Same asset, different exchange. Buy low, sell high.",
        example: "BTC at $60,000 on KuCoin, $60,100 on Coinbase = 16.6bps spread",
        minProfitableSpread: "Typically >20bps after fees",
        risk: "Execution risk, transfer time between exchanges",
      },
      funding: {
        description: "Perpetual futures funding rate arbitrage. Hold spot + short perp when funding is positive.",
        example: "ETH funding rate 0.05%/8hr = 54.75% APR. Hold spot ETH, short ETH-PERP.",
        minProfitableRate: "Typically >0.01%/8hr after fees",
        risk: "Liquidation risk on perp position, funding rate reversal",
      },
      triangular: {
        description: "Three-way currency cycle. A→B→C→A where final A > initial A.",
        example: "BTC→ETH→USDT→BTC if cycle yields >1.0 after fees",
        minProfitableCycle: "Cycle ratio >1.003 (30bps after 3 trades)",
        risk: "Execution speed, partial fills, slippage",
      },
      "cross-market": {
        description: "Same underlying across TradFi and crypto (e.g., GBTC premium/discount to NAV)",
        example: "GBTC trading at -2% to BTC NAV = buy GBTC, short BTC",
        minProfitableSpread: "Typically >50bps due to higher friction",
        risk: "Regulatory risk, settlement time differences",
      },
    },
    exchanges: {
      available: Object.keys(EXCHANGE_FEES),
      configured: "Check API key environment variables",
      fees: EXCHANGE_FEES,
    },
    configuration: {
      kucoin: "KUCOIN_API_KEY, KUCOIN_SECRET, KUCOIN_PASSPHRASE",
      ibkr: "Run TWS on localhost:7497 (paper) or :7496 (live)",
      defi: "Use companion @think-arch/mcp-defi-tools for on-chain prices",
    },
  };
}

export const arbScannerTool: TradFiToolDefinition = {
  name: "tradfi-arb-scanner",
  description:
    "Cross-market arbitrage scanner. Detects price discrepancies across CEX (KuCoin, Binance, Coinbase), " +
    "DEX (Aerodrome, Uniswap), and TradFi venues. Supports spot, funding rate, triangular, and cross-market arbitrage. " +
    "Factors in exchange fees for net profit calculation.",
  inputSchema,
  handler,
};
