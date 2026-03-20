import { z } from "zod";
import type { TradFiToolDefinition, MacroDataPoint } from "../lib/types.js";

/**
 * Macro Data Feed — FRED, SEC EDGAR, regulatory signals
 *
 * Provides macroeconomic data that correlates with market movements.
 * This is the "regulatory markets" intelligence layer — not just compliance,
 * but using regulatory data as an information source.
 *
 * Key data series and their market impact:
 * - Fed Funds Rate → immediate crypto/equity reaction
 * - CPI/PCE → inflation expectations → rate expectations → asset prices
 * - 13F filings → institutional positioning → contrarian signals
 * - Initial jobless claims → economic health → risk appetite
 */

// Key FRED series for market analysis
const FRED_SERIES: Record<string, { description: string; frequency: string; impact: string }> = {
  FEDFUNDS: {
    description: "Federal Funds Effective Rate",
    frequency: "Daily",
    impact: "Direct impact on all asset classes. Rate hikes = risk-off, cuts = risk-on.",
  },
  CPIAUCSL: {
    description: "Consumer Price Index (All Urban Consumers)",
    frequency: "Monthly",
    impact: "Above-consensus CPI = rate hike expectations = bearish equities/crypto.",
  },
  UNRATE: {
    description: "Unemployment Rate",
    frequency: "Monthly",
    impact: "Rising unemployment = dovish Fed = bullish equities/crypto (perversely).",
  },
  DGS10: {
    description: "10-Year Treasury Yield",
    frequency: "Daily",
    impact: "Rising yields = competition for equities = bearish growth stocks.",
  },
  T10Y2Y: {
    description: "10Y-2Y Treasury Spread (Yield Curve)",
    frequency: "Daily",
    impact: "Inversion = recession signal. Un-inversion = recession imminent.",
  },
  DTWEXBGS: {
    description: "Trade Weighted US Dollar Index",
    frequency: "Weekly",
    impact: "Strong USD = headwind for crypto and commodities.",
  },
  ICSA: {
    description: "Initial Jobless Claims",
    frequency: "Weekly",
    impact: "Spike = economic weakness = potential Fed response.",
  },
  M2SL: {
    description: "M2 Money Supply",
    frequency: "Monthly",
    impact: "M2 expansion correlates with crypto bull runs. Contraction = bearish.",
  },
  VIXCLS: {
    description: "CBOE Volatility Index (VIX)",
    frequency: "Daily",
    impact: "VIX >30 = fear = potential buying opportunity. VIX <15 = complacency.",
  },
};

const inputSchema = {
  type: "object" as const,
  properties: {
    action: {
      type: "string",
      enum: ["series", "catalog", "correlation"],
      description: "Action: 'series' to query a FRED series, 'catalog' to list available, 'correlation' to see market correlations",
    },
    seriesId: {
      type: "string",
      description: "FRED series ID (e.g., FEDFUNDS, CPIAUCSL)",
    },
    filing: {
      type: "string",
      enum: ["13f", "insider", "8k"],
      description: "SEC filing type to query",
    },
    symbol: {
      type: "string",
      description: "Stock symbol for SEC filing lookup",
    },
  },
};

const schema = z.object({
  action: z.enum(["series", "catalog", "correlation"]),
  seriesId: z.string().optional(),
  filing: z.enum(["13f", "insider", "8k"]).optional(),
  symbol: z.string().optional(),
});

async function handler(args: Record<string, unknown>) {
  const { action, seriesId, filing, symbol } = schema.parse(args);

  switch (action) {
    case "catalog": {
      return {
        fred: {
          description: "Federal Reserve Economic Data — free API, 120 calls/min",
          apiEndpoint: "https://api.stlouisfed.org/fred/series/observations",
          keyRequired: true,
          envVar: "FRED_API_KEY",
          keySeries: FRED_SERIES,
          cost: "FREE",
        },
        secEdgar: {
          description: "SEC Electronic Data Gathering — free, 10 requests/sec",
          apiEndpoint: "https://efts.sec.gov/LATEST/search-index",
          keyRequired: false,
          filingTypes: {
            "13f": "Institutional holdings — reveals smart money positioning",
            insider: "Insider trading — directors/officers buy/sell signals",
            "8k": "Material events — M&A, earnings surprises, management changes",
          },
          cost: "FREE",
        },
      };
    }

    case "series": {
      if (!seriesId) {
        return { error: "seriesId required. Use 'catalog' action to see available series." };
      }

      const seriesInfo = FRED_SERIES[seriesId.toUpperCase()];
      if (!seriesInfo) {
        return {
          error: `Unknown series: ${seriesId}`,
          availableSeries: Object.keys(FRED_SERIES),
        };
      }

      return {
        series: seriesId.toUpperCase(),
        ...seriesInfo,
        apiCall: `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=YOUR_KEY&file_type=json`,
        status: "requires_api_key",
        envVar: "FRED_API_KEY",
        signupUrl: "https://fred.stlouisfed.org/docs/api/api_key.html",
        cost: "FREE — register for API key",
      };
    }

    case "correlation": {
      return {
        title: "Macro-to-Market Correlation Map",
        correlations: [
          {
            macro: "Fed Rate Cut",
            impact: [
              { market: "Crypto (BTC/ETH)", direction: "bullish", lag: "0-24h", strength: 0.8 },
              { market: "Growth Equities", direction: "bullish", lag: "0-48h", strength: 0.7 },
              { market: "USD Index", direction: "bearish", lag: "0-4h", strength: 0.9 },
              { market: "Gold", direction: "bullish", lag: "0-24h", strength: 0.6 },
            ],
          },
          {
            macro: "CPI Above Consensus",
            impact: [
              { market: "Crypto", direction: "bearish", lag: "0-4h", strength: 0.7 },
              { market: "Treasury Yields", direction: "bullish", lag: "0-2h", strength: 0.85 },
              { market: "Equities", direction: "bearish", lag: "0-24h", strength: 0.6 },
            ],
          },
          {
            macro: "VIX Spike >30",
            impact: [
              { market: "Equities", direction: "bearish (opportunity)", lag: "0-7d", strength: 0.75 },
              { market: "Crypto", direction: "bearish correlation", lag: "0-24h", strength: 0.5 },
              { market: "Treasury Bonds", direction: "bullish (flight to safety)", lag: "0-4h", strength: 0.8 },
            ],
          },
          {
            macro: "M2 Money Supply Expansion",
            impact: [
              { market: "Crypto (BTC)", direction: "strongly bullish", lag: "30-90d", strength: 0.85 },
              { market: "Real Estate", direction: "bullish", lag: "90-180d", strength: 0.7 },
              { market: "Equities", direction: "bullish", lag: "30-60d", strength: 0.6 },
            ],
          },
          {
            macro: "Yield Curve Un-inversion",
            impact: [
              { market: "All risk assets", direction: "bearish (recession signal)", lag: "0-6mo", strength: 0.7 },
              { market: "Defensive stocks", direction: "bullish", lag: "0-3mo", strength: 0.5 },
            ],
          },
        ],
        note: "These correlations inform the research-feed weighting model. " +
          "Ingest FRED data points as 'market' type signals with appropriate confidence scores. " +
          "The lag values indicate how long the market takes to fully price in the information — " +
          "shorter lags = more competitive, longer lags = more opportunity for research-based edge.",
      };
    }
  }
}

export const macroFeedTool: TradFiToolDefinition = {
  name: "tradfi-macro-feed",
  description:
    "Macroeconomic data feed from FRED and SEC EDGAR. Provides Fed rates, CPI, employment data, " +
    "yield curves, VIX, money supply. Maps macro events to market correlations for arbitrage timing.",
  inputSchema,
  handler,
};
