/**
 * MCP Registration — Generate config for ~/.claude.json
 *
 * Outputs the MCP server configuration that registers this server
 * globally with Claude Code. Once registered, the want engine
 * detects the DeFi domain and begins skill genesis.
 */

import { ALL_TOOLS } from "../index.js";
import { DEFI_DOMAIN, computeWantScore, generateSkillCandidates } from "./want-engine.js";

export interface McpRegistration {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/**
 * Generate the MCP server registration config for ~/.claude.json
 */
export function generateRegistration(options?: {
  alchemyKey?: string;
  infuraKey?: string;
  privateKey?: string;
  provider?: string;
}): { mcpServers: Record<string, McpRegistration> } {
  const env: Record<string, string> = {};

  if (options?.alchemyKey) env.ALCHEMY_API_KEY = options.alchemyKey;
  if (options?.infuraKey) env.INFURA_API_KEY = options.infuraKey;
  if (options?.privateKey) env.DEFI_PRIVATE_KEY = options.privateKey;
  if (options?.provider) env.DEFI_PROVIDER = options.provider;

  return {
    mcpServers: {
      "defi-tools": {
        command: "npx",
        args: ["-y", "@think-arch/mcp-defi-tools"],
        ...(Object.keys(env).length > 0 ? { env } : {}),
      },
    },
  };
}

/**
 * Generate a diagnostic report of the MCP registration state
 */
export function generateDiagnostic() {
  const wantScore = computeWantScore(DEFI_DOMAIN);
  const candidates = generateSkillCandidates(DEFI_DOMAIN);

  return {
    server: {
      name: "defi-tools",
      version: "0.1.0",
      transport: "stdio",
      tools: ALL_TOOLS.length,
      toolNames: ALL_TOOLS.map((t) => t.name),
    },
    domain: {
      name: DEFI_DOMAIN.domain,
      subdomains: DEFI_DOMAIN.subdomains,
      toolCount: DEFI_DOMAIN.tool_count,
      existingSkills: DEFI_DOMAIN.existing_skills.length,
      gap: DEFI_DOMAIN.gap,
    },
    wantEngine: {
      score: wantScore,
      interpretation:
        wantScore > 30
          ? "CRITICAL GAP — highest priority for skill genesis"
          : wantScore > 15
            ? "HIGH GAP — significant skill development needed"
            : wantScore > 5
              ? "MODERATE GAP — some skills exist, room for improvement"
              : "LOW GAP — domain well-covered",
      preferenceWeights: DEFI_DOMAIN.preference_weights,
    },
    skillCandidates: candidates,
    incomeChains: DEFI_DOMAIN.income_chains.map((c) => ({
      name: c.name,
      toolCount: c.tools.length,
      budget: c.budget_profile,
      risk: c.risk_level,
      frequency: c.expected_frequency,
    })),
  };
}
