import { describe, it, expect } from "vitest";
import { ALL_TOOLS } from "../../src/index.js";

describe("Tool Registry", () => {
  it("should register all 20 tools", () => {
    expect(ALL_TOOLS.length).toBe(20);
  });

  it("should have unique tool names", () => {
    const names = ALL_TOOLS.map((t) => t.name);
    const unique = new Set(names);
    expect(unique.size).toBe(names.length);
  });

  it("all tools should have defi- prefix", () => {
    for (const tool of ALL_TOOLS) {
      expect(tool.name).toMatch(/^defi-/);
    }
  });

  it("all tools should have description", () => {
    for (const tool of ALL_TOOLS) {
      expect(tool.description.length).toBeGreaterThan(10);
    }
  });

  it("all tools should have inputSchema", () => {
    for (const tool of ALL_TOOLS) {
      expect(tool.inputSchema).toBeDefined();
      expect(tool.inputSchema.type).toBe("object");
    }
  });

  it("all tools should have handler function", () => {
    for (const tool of ALL_TOOLS) {
      expect(typeof tool.handler).toBe("function");
    }
  });

  const expectedTools = [
    "defi-chain-info",
    "defi-wallet-balance",
    "defi-token-info",
    "defi-pool-info",
    "defi-budget-status",
    "defi-swap-quote",
    "defi-swap-execute",
    "defi-pool-monitor",
    "defi-liquidity-add",
    "defi-liquidity-remove",
    "defi-yield-compare",
    "defi-tx-analyze",
    "defi-frontrun-detect",
    "defi-mempool-watch",
    "defi-arbitrage-scan",
    "defi-gas-optimize",
    "defi-portfolio-track",
    "defi-token-deploy",
    "defi-skale-bite-audit",
    "defi-research-feed",
  ];

  for (const name of expectedTools) {
    it(`should include ${name}`, () => {
      const tool = ALL_TOOLS.find((t) => t.name === name);
      expect(tool).toBeDefined();
    });
  }
});
