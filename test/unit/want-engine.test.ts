import { describe, it, expect } from "vitest";
import {
  DEFI_DOMAIN,
  computeWantScore,
  generateSkillCandidates,
} from "../../src/integration/want-engine.js";
import { generateRegistration, generateDiagnostic } from "../../src/integration/mcp-registration.js";

describe("Want Engine Integration", () => {
  it("should have correct domain descriptor", () => {
    expect(DEFI_DOMAIN.mcp_server).toBe("defi-tools");
    expect(DEFI_DOMAIN.domain).toBe("defi_trading");
    expect(DEFI_DOMAIN.tool_count).toBe(20);
    expect(DEFI_DOMAIN.subdomains.length).toBe(7);
    expect(DEFI_DOMAIN.existing_skills).toHaveLength(0);
  });

  it("should compute want score = 40 for uncovered domain", () => {
    // 20 tools × (1 - 0) × 2.0 = 40
    const score = computeWantScore(DEFI_DOMAIN);
    expect(score).toBe(40);
  });

  it("should compute lower score as skills are added", () => {
    const partialCoverage = {
      ...DEFI_DOMAIN,
      existing_skills: ["skill-1", "skill-2", "skill-3", "skill-4", "skill-5"],
    };
    // 20 × (1 - 5/20) × 2.0 = 20 × 0.75 × 2.0 = 30
    const score = computeWantScore(partialCoverage);
    expect(score).toBe(30);
  });

  it("should have 4 income chains", () => {
    expect(DEFI_DOMAIN.income_chains).toHaveLength(4);
  });

  it("should have correct preference weights", () => {
    expect(DEFI_DOMAIN.preference_weights.income_automation).toBe(2.0);
    expect(DEFI_DOMAIN.preference_weights.financial_markets).toBe(1.8);
    expect(DEFI_DOMAIN.preference_weights.blockchain_security).toBe(1.6);
  });

  it("should generate 4 skill candidates from income chains", () => {
    const candidates = generateSkillCandidates(DEFI_DOMAIN);
    expect(candidates).toHaveLength(4);
    expect(candidates[0].name).toBe("defi-arbitrage-capture");
    expect(candidates[0].preference_boost).toBe(2.0);
  });

  it("should generate valid MCP registration", () => {
    const reg = generateRegistration({ alchemyKey: "test-key" });
    expect(reg.mcpServers["defi-tools"]).toBeDefined();
    expect(reg.mcpServers["defi-tools"].command).toBe("npx");
    expect(reg.mcpServers["defi-tools"].env?.ALCHEMY_API_KEY).toBe("test-key");
  });

  it("should generate diagnostic report", () => {
    const diag = generateDiagnostic();
    expect(diag.server.tools).toBe(20);
    expect(diag.wantEngine.score).toBe(40);
    expect(diag.wantEngine.interpretation).toContain("CRITICAL GAP");
    expect(diag.skillCandidates).toHaveLength(4);
    expect(diag.incomeChains).toHaveLength(4);
  });
});
