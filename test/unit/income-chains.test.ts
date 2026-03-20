import { describe, it, expect } from "vitest";
import { runIntelligenceLoop } from "../../src/integration/income-chains.js";
import { ALL_TOOLS } from "../../src/index.js";

describe("Income Chains", () => {
  it("should run intelligence loop (no external calls)", async () => {
    const result = await runIntelligenceLoop();
    expect(result.completed).toBe(true);
    expect(result.compositeScore).toBeDefined();
    expect(result.notebookActions).toHaveLength(4);
    expect(result.log.length).toBeGreaterThanOrEqual(3);
  });

  it("should have all tools required by income chains available", () => {
    const toolNames = new Set(ALL_TOOLS.map((t) => t.name));
    const requiredTools = [
      // Arbitrage chain
      "defi-arbitrage-scan", "defi-swap-quote", "defi-gas-optimize",
      "defi-budget-status", "defi-swap-execute", "defi-portfolio-track",
      // Yield chain
      "defi-yield-compare", "defi-pool-info", "defi-pool-monitor",
      "defi-liquidity-remove", "defi-liquidity-add",
      // MEV chain
      "defi-frontrun-detect", "defi-tx-analyze", "defi-mempool-watch",
      "defi-skale-bite-audit", "defi-research-feed",
    ];

    for (const tool of requiredTools) {
      expect(toolNames.has(tool), `Missing tool: ${tool}`).toBe(true);
    }
  });
});
