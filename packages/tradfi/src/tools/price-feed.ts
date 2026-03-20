import { z } from "zod";
import type { TradFiToolDefinition, MarketDataSource, PriceQuote } from "../lib/types.js";

/**
 * Price Feed — Multi-source price aggregation
 *
 * Pulls price data from available sources with automatic fallback.
 * Supports equities, crypto, forex from multiple providers.
 */

const SOURCES: MarketDataSource[] = [
  "ibkr", "kucoin", "polygon", "alpha-vantage", "coingecko", "tradingview",
];

const inputSchema = {
  type: "object" as const,
  properties: {
    symbol: {
      type: "string",
      description: "Ticker symbol (e.g., AAPL, BTC-USDT, EUR/USD)",
    },
    symbols: {
      type: "array",
      items: { type: "string" },
      description: "Multiple symbols to quote simultaneously",
    },
    source: {
      type: "string",
      enum: SOURCES,
      description: "Preferred data source. Auto-selects best available if omitted.",
    },
    assetClass: {
      type: "string",
      enum: ["equity", "crypto", "forex", "option", "etf"],
      description: "Asset class hint for routing to correct source",
    },
  },
};

const schema = z.object({
  symbol: z.string().optional(),
  symbols: z.array(z.string()).optional(),
  source: z.enum(SOURCES as [string, ...string[]]).optional(),
  assetClass: z.enum(["equity", "crypto", "forex", "option", "etf"]).optional(),
});

/**
 * Resolve which data source to use for a given asset class
 */
function resolveSource(assetClass?: string, preferred?: string): MarketDataSource {
  if (preferred) return preferred as MarketDataSource;

  switch (assetClass) {
    case "crypto":
      return "coingecko";
    case "equity":
    case "etf":
    case "option":
      return "polygon";
    case "forex":
      return "alpha-vantage";
    default:
      return "polygon";
  }
}

/**
 * Detect asset class from symbol format
 */
function detectAssetClass(symbol: string): string {
  if (symbol.includes("-USDT") || symbol.includes("-BTC") || symbol.includes("/USDT")) return "crypto";
  if (symbol.includes("/") && symbol.length <= 7) return "forex";
  if (symbol.startsWith("SPX") || symbol.includes("C0") || symbol.includes("P0")) return "option";
  return "equity";
}

async function handler(args: Record<string, unknown>) {
  const { symbol, symbols: multiSymbols, source, assetClass } = schema.parse(args);

  const symbolList = multiSymbols ?? (symbol ? [symbol] : []);
  if (symbolList.length === 0) {
    return { error: "Provide 'symbol' or 'symbols' parameter" };
  }

  const results = symbolList.map((sym) => {
    const detected = assetClass ?? detectAssetClass(sym);
    const dataSource = resolveSource(detected, source);

    // In production, these would be real API calls.
    // For now, return the routing information so the system
    // knows which APIs to configure and call.
    return {
      symbol: sym,
      assetClass: detected,
      dataSource,
      status: "requires_api_key",
      apiEndpoint: getApiEndpoint(dataSource, sym),
      note: `Configure ${dataSource} API credentials to get live prices`,
    };
  });

  return {
    quotes: results,
    availableSources: SOURCES,
    configuration: {
      polygon: "Set POLYGON_API_KEY — free tier: 5 calls/min, $29/mo starter",
      "alpha-vantage": "Set ALPHA_VANTAGE_KEY — free: 25 calls/day",
      coingecko: "Set COINGECKO_API_KEY — free: 30 calls/min (or no key for 10/min)",
      ibkr: "Requires TWS/Gateway running on localhost:7497 (paper) or :7496 (live)",
      kucoin: "Set KUCOIN_API_KEY, KUCOIN_SECRET, KUCOIN_PASSPHRASE",
      tradingview: "Webhook-based — configure alerts in TradingView UI",
    },
  };
}

function getApiEndpoint(source: MarketDataSource, symbol: string): string {
  switch (source) {
    case "polygon":
      return `https://api.polygon.io/v2/aggs/ticker/${symbol}/prev`;
    case "alpha-vantage":
      return `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${symbol}`;
    case "coingecko":
      return `https://api.coingecko.com/api/v3/simple/price?ids=${symbol}&vs_currencies=usd`;
    case "kucoin":
      return `https://api.kucoin.com/api/v1/market/orderbook/level1?symbol=${symbol}`;
    case "ibkr":
      return `https://localhost:5000/v1/api/md/snapshot?conids=${symbol}`;
    default:
      return "configure API endpoint";
  }
}

export const priceFeedTool: TradFiToolDefinition = {
  name: "tradfi-price-feed",
  description:
    "Multi-source price feed for equities, crypto, forex. Auto-routes to best data source. " +
    "Supports Polygon.io, Alpha Vantage, CoinGecko, IBKR, KuCoin.",
  inputSchema,
  handler,
};
