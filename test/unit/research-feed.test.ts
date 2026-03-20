import { describe, it, expect } from "vitest";
import { ALL_TOOLS } from "../../src/index.js";

describe("Research Feed Tool", () => {
  const tool = ALL_TOOLS.find((t) => t.name === "defi-research-feed")!;

  it("should list available data sources", async () => {
    const result = (await tool.handler({ action: "sources" })) as Record<
      string,
      unknown
    >;
    expect(result.available).toBeDefined();
    expect(Array.isArray(result.available)).toBe(true);
    expect((result.available as unknown[]).length).toBeGreaterThan(5);
  });

  it("should ingest a research signal", async () => {
    const result = (await tool.handler({
      action: "ingest",
      signal: {
        source: "test-source",
        type: "market",
        confidence: 0.85,
        summary: "ETH/USDC pool TVL increasing on Aerodrome",
        data: { tvl: "50M", change: "+5%" },
      },
    })) as Record<string, unknown>;
    expect(result.ingested).toBe(true);
  });

  it("should query ingested signals", async () => {
    // Ingest a signal first
    await tool.handler({
      action: "ingest",
      signal: {
        source: "arxiv",
        type: "academic",
        confidence: 0.9,
        summary: "New MEV mitigation strategy via encrypted mempools",
        data: {},
      },
    });

    const result = (await tool.handler({
      action: "query",
      query: { type: "academic", minConfidence: 0.8 },
    })) as Record<string, unknown>;

    expect(result.total).toBeGreaterThan(0);
  });

  it("should compute weighted analysis", async () => {
    const result = (await tool.handler({
      action: "weight",
      weights: {
        market: 1.8,
        academic: 1.6,
        protocol: 1.4,
        sentiment: 1.0,
        risk: 2.0,
      },
    })) as Record<string, unknown>;

    expect(result.compositeScore).toBeDefined();
    expect(result.interpretation).toBeDefined();
  });
});
