import { z } from "zod";
import type { DefiToolDefinition } from "../lib/types.js";

/**
 * Research Feed Tool — Intelligence layer for autonomous DeFi analysis.
 *
 * Mirrors the autoresearch pattern: external data corpora (market data,
 * academic research, scientific papers) feed into the system's weighting
 * and decision analysis. NOT directing trades — indicating, eluding,
 * adding external intelligence signals.
 *
 * Data sources:
 * - On-chain analytics (direct via other tools)
 * - Market data feeds (CoinGecko, DeFiLlama)
 * - Academic research (arXiv quantitative finance, SSRN)
 * - Protocol documentation and audits
 * - NotebookLM corpus integration for deep analysis
 *
 * The research feed provides context signals that the want engine uses
 * to weight skill genesis and income chain evaluation.
 */

interface ResearchSignal {
  source: string;
  type: "market" | "academic" | "protocol" | "sentiment" | "risk";
  confidence: number;
  summary: string;
  data: Record<string, unknown>;
  timestamp: number;
}

// ── In-memory signal store (persisted across tool calls within session) ──
const signals: ResearchSignal[] = [];

const inputSchema = {
  type: "object" as const,
  properties: {
    action: {
      type: "string",
      enum: ["ingest", "query", "weight", "sources"],
      description:
        "Action: 'ingest' to add a research signal, 'query' to retrieve signals, 'weight' to compute weighted analysis, 'sources' to list available data sources",
    },
    signal: {
      type: "object",
      properties: {
        source: { type: "string", description: "Data source identifier" },
        type: {
          type: "string",
          enum: ["market", "academic", "protocol", "sentiment", "risk"],
        },
        confidence: {
          type: "number",
          description: "Confidence score 0-1",
        },
        summary: { type: "string", description: "Human-readable summary" },
        data: { type: "object", description: "Structured data payload" },
      },
      description: "Research signal to ingest (for 'ingest' action)",
    },
    query: {
      type: "object",
      properties: {
        type: { type: "string", description: "Filter by signal type" },
        source: { type: "string", description: "Filter by source" },
        minConfidence: {
          type: "number",
          description: "Minimum confidence threshold",
        },
        limit: { type: "number", description: "Max results" },
      },
      description: "Query parameters (for 'query' action)",
    },
    weights: {
      type: "object",
      properties: {
        market: { type: "number", description: "Weight for market signals" },
        academic: {
          type: "number",
          description: "Weight for academic signals",
        },
        protocol: {
          type: "number",
          description: "Weight for protocol signals",
        },
        sentiment: {
          type: "number",
          description: "Weight for sentiment signals",
        },
        risk: { type: "number", description: "Weight for risk signals" },
      },
      description: "Custom weights for analysis (for 'weight' action)",
    },
  },
};

const schema = z.object({
  action: z.enum(["ingest", "query", "weight", "sources"]),
  signal: z
    .object({
      source: z.string(),
      type: z.enum(["market", "academic", "protocol", "sentiment", "risk"]),
      confidence: z.number().min(0).max(1),
      summary: z.string(),
      data: z.record(z.unknown()).default({}),
    })
    .optional(),
  query: z
    .object({
      type: z
        .enum(["market", "academic", "protocol", "sentiment", "risk"])
        .optional(),
      source: z.string().optional(),
      minConfidence: z.number().min(0).max(1).optional(),
      limit: z.number().default(20),
    })
    .optional(),
  weights: z
    .object({
      market: z.number().default(1.8),
      academic: z.number().default(1.6),
      protocol: z.number().default(1.4),
      sentiment: z.number().default(1.0),
      risk: z.number().default(2.0),
    })
    .optional(),
});

// ── Available data source descriptors ──
const DATA_SOURCES = [
  {
    id: "defi-llama",
    name: "DeFiLlama",
    type: "market",
    description: "TVL, yield, protocol analytics across all chains",
    url: "https://api.llama.fi",
    integration: "API (free, no key)",
  },
  {
    id: "coingecko",
    name: "CoinGecko",
    type: "market",
    description: "Token prices, market cap, volume, historical data",
    url: "https://api.coingecko.com/api/v3",
    integration: "API (free tier)",
  },
  {
    id: "dune-analytics",
    name: "Dune Analytics",
    type: "market",
    description: "Custom on-chain queries, MEV dashboards, protocol metrics",
    url: "https://dune.com",
    integration: "API (requires key)",
  },
  {
    id: "arxiv-qfin",
    name: "arXiv Quantitative Finance",
    type: "academic",
    description:
      "Academic papers on market microstructure, MEV, AMM design, optimal execution",
    url: "https://arxiv.org/list/q-fin/recent",
    integration: "NotebookLM corpus",
  },
  {
    id: "ssrn-fin",
    name: "SSRN Finance",
    type: "academic",
    description: "Working papers on DeFi, blockchain economics, tokenomics",
    url: "https://papers.ssrn.com",
    integration: "NotebookLM corpus",
  },
  {
    id: "protocol-audits",
    name: "Protocol Audit Reports",
    type: "protocol",
    description:
      "Security audits from Trail of Bits, OpenZeppelin, Spearbit, Cantina",
    integration: "NotebookLM corpus",
  },
  {
    id: "eigenphi",
    name: "EigenPhi",
    type: "market",
    description: "MEV transaction analysis, sandwich attack tracking, arbitrage data",
    url: "https://eigenphi.io",
    integration: "Web scraping / API",
  },
  {
    id: "flashbots",
    name: "Flashbots Research",
    type: "academic",
    description: "MEV research, PBS design, order flow analysis",
    url: "https://writings.flashbots.net",
    integration: "NotebookLM corpus",
  },
  {
    id: "on-chain-tools",
    name: "On-Chain DeFi Tools",
    type: "protocol",
    description:
      "Direct on-chain data via companion MCP tools (chain-info, pool-info, tx-analyze, etc.)",
    integration: "Internal MCP tools",
  },
];

async function handler(args: Record<string, unknown>) {
  const { action, signal, query, weights } = schema.parse(args);

  switch (action) {
    case "ingest": {
      if (!signal) return { error: "Signal required for 'ingest' action" };
      const entry: ResearchSignal = {
        ...signal,
        timestamp: Date.now(),
      };
      signals.push(entry);
      return {
        ingested: true,
        totalSignals: signals.length,
        signal: {
          source: entry.source,
          type: entry.type,
          confidence: entry.confidence,
          summary: entry.summary,
        },
      };
    }

    case "query": {
      let filtered = [...signals];
      if (query?.type) filtered = filtered.filter((s) => s.type === query.type);
      if (query?.source)
        filtered = filtered.filter((s) => s.source === query.source);
      if (query?.minConfidence)
        filtered = filtered.filter(
          (s) => s.confidence >= query.minConfidence!,
        );
      filtered.sort((a, b) => b.confidence - a.confidence);
      const limit = query?.limit ?? 20;
      return {
        total: filtered.length,
        signals: filtered.slice(0, limit).map((s) => ({
          source: s.source,
          type: s.type,
          confidence: s.confidence,
          summary: s.summary,
          data: s.data,
          age: `${Math.round((Date.now() - s.timestamp) / 1000)}s ago`,
        })),
      };
    }

    case "weight": {
      const w = weights ?? {
        market: 1.8,
        academic: 1.6,
        protocol: 1.4,
        sentiment: 1.0,
        risk: 2.0,
      };

      // Group signals by type and compute weighted scores
      const grouped: Record<string, ResearchSignal[]> = {};
      for (const s of signals) {
        (grouped[s.type] ??= []).push(s);
      }

      const analysis: Record<
        string,
        { count: number; avgConfidence: number; weightedScore: number; topSignals: string[] }
      > = {};

      for (const [type, sigs] of Object.entries(grouped)) {
        const avgConf =
          sigs.reduce((sum, s) => sum + s.confidence, 0) / sigs.length;
        const weight = w[type as keyof typeof w] ?? 1.0;
        analysis[type] = {
          count: sigs.length,
          avgConfidence: Math.round(avgConf * 100) / 100,
          weightedScore: Math.round(avgConf * weight * 100) / 100,
          topSignals: sigs
            .sort((a, b) => b.confidence - a.confidence)
            .slice(0, 3)
            .map((s) => s.summary),
        };
      }

      // Composite score
      const allScores = Object.values(analysis).map((a) => a.weightedScore);
      const compositeScore =
        allScores.length > 0
          ? Math.round(
              (allScores.reduce((sum, s) => sum + s, 0) / allScores.length) *
                100,
            ) / 100
          : 0;

      return {
        weights: w,
        signalCount: signals.length,
        analysis,
        compositeScore,
        interpretation:
          compositeScore > 1.5
            ? "Strong convergent signals — high-confidence opportunity indicators"
            : compositeScore > 1.0
              ? "Moderate signals — further research recommended before action"
              : compositeScore > 0.5
                ? "Weak signals — insufficient evidence for decision-making"
                : "No meaningful signals — data collection needed",
      };
    }

    case "sources": {
      return {
        available: DATA_SOURCES,
        ingestedSignalCount: signals.length,
        signalTypes: {
          market: signals.filter((s) => s.type === "market").length,
          academic: signals.filter((s) => s.type === "academic").length,
          protocol: signals.filter((s) => s.type === "protocol").length,
          sentiment: signals.filter((s) => s.type === "sentiment").length,
          risk: signals.filter((s) => s.type === "risk").length,
        },
        notebookLmIntegration:
          "Use NotebookLM to create research notebooks from arXiv, SSRN, audit reports. " +
          "Query notebooks via cross_notebook_query, then ingest findings as research signals. " +
          "The weighted analysis maps to want engine preference scores " +
          "(income_automation: 2.0x, financial_markets: 1.8x, blockchain_security: 1.6x).",
      };
    }
  }
}

export const researchFeedTool: DefiToolDefinition = {
  name: "defi-research-feed",
  description:
    "Research intelligence layer for autonomous DeFi analysis. Ingest signals from market data, academic research, protocol audits, and on-chain analytics. " +
    "Compute weighted analysis that feeds into want engine skill genesis. " +
    "Integrates with NotebookLM for deep corpus analysis (arXiv, SSRN, audit reports). " +
    "NOT directing trades — providing intelligence signals for autonomous discovery.",
  inputSchema,
  handler,
};
