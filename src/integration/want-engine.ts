/**
 * Want Engine Integration — Domain descriptor + preference mapping
 *
 * When this MCP registers globally, the want engine's world-model builder
 * detects the DeFi domain and computes skill gap scores. This module
 * provides the domain descriptor and preference weights that drive
 * autonomous skill genesis.
 */

export interface DomainDescriptor {
  mcp_server: string;
  domain: string;
  subdomains: string[];
  tool_count: number;
  existing_skills: string[];
  gap: string;
  preference_weights: Record<string, number>;
  income_chains: IncomeChain[];
}

export interface IncomeChain {
  name: string;
  description: string;
  tools: string[];
  trigger: string;
  budget_profile: "zero" | "micro" | "standard";
  expected_frequency: string;
  risk_level: "low" | "medium" | "high";
}

export const DEFI_DOMAIN: DomainDescriptor = {
  mcp_server: "defi-tools",
  domain: "defi_trading",
  subdomains: [
    "token_operations",
    "amm_trading",
    "liquidity_management",
    "mev_research",
    "yield_optimization",
    "security_auditing",
    "research_intelligence",
  ],
  tool_count: 20,
  existing_skills: [],
  gap: "Active MCP with no autoresearch skills — domain entirely uncovered",
  preference_weights: {
    income_automation: 2.0,
    financial_markets: 1.8,
    blockchain_security: 1.6,
    quantitative_research: 1.4,
    risk_management: 1.2,
  },
  income_chains: [
    {
      name: "arbitrage-capture",
      description:
        "Detect cross-DEX price discrepancies and execute budget-gated arbitrage swaps",
      tools: [
        "defi-arbitrage-scan",
        "defi-swap-quote",
        "defi-gas-optimize",
        "defi-budget-status",
        "defi-swap-execute",
        "defi-portfolio-track",
      ],
      trigger: "Price spread > 30bps between monitored pools",
      budget_profile: "micro",
      expected_frequency: "Multiple per day on active pairs",
      risk_level: "medium",
    },
    {
      name: "yield-rebalancer",
      description:
        "Monitor LP positions, compare yield opportunities, rebalance when significantly better options exist",
      tools: [
        "defi-yield-compare",
        "defi-pool-info",
        "defi-pool-monitor",
        "defi-portfolio-track",
        "defi-liquidity-remove",
        "defi-swap-execute",
        "defi-liquidity-add",
        "defi-budget-status",
      ],
      trigger: "APR differential > 5% between current position and best available",
      budget_profile: "standard",
      expected_frequency: "Weekly rebalancing cycles",
      risk_level: "medium",
    },
    {
      name: "mev-research-bounty",
      description:
        "Detect MEV patterns, audit SKALE encryption, produce security findings for bug bounties",
      tools: [
        "defi-frontrun-detect",
        "defi-tx-analyze",
        "defi-mempool-watch",
        "defi-skale-bite-audit",
        "defi-research-feed",
      ],
      trigger: "Continuous monitoring + scheduled audit cadence",
      budget_profile: "zero",
      expected_frequency: "Continuous analysis, monthly reports",
      risk_level: "low",
    },
    {
      name: "intelligence-loop",
      description:
        "Ingest research signals from academic papers, market data, audits. Weight and feed into strategy selection.",
      tools: [
        "defi-research-feed",
        "defi-yield-compare",
        "defi-arbitrage-scan",
        "defi-pool-monitor",
      ],
      trigger: "New signals from NotebookLM corpus queries or market data feeds",
      budget_profile: "zero",
      expected_frequency: "Continuous signal ingestion",
      risk_level: "low",
    },
  ],
};

/**
 * Compute the want score for this MCP domain.
 *
 * Formula: tool_count × (1 - skill_coverage) × max(preference_weights)
 * A domain with 20 tools, 0 skills, and 2.0x preference = score of 40.
 */
export function computeWantScore(descriptor: DomainDescriptor): number {
  const coverage =
    descriptor.existing_skills.length / descriptor.tool_count;
  const maxWeight = Math.max(
    ...Object.values(descriptor.preference_weights),
  );
  return descriptor.tool_count * (1 - coverage) * maxWeight;
}

/**
 * Generate skill genesis candidates from income chains.
 * Each income chain becomes a candidate skill for autoresearch evaluation.
 */
export function generateSkillCandidates(
  descriptor: DomainDescriptor,
): SkillCandidate[] {
  return descriptor.income_chains.map((chain) => ({
    name: `defi-${chain.name}`,
    domain: descriptor.domain,
    tools_required: chain.tools,
    evaluation_criteria: {
      testnet_success_rate: 0.7, // 70% threshold for autoresearch
      budget_compliance: 1.0, // Must always stay within budget
      profit_positive: chain.budget_profile !== "zero", // Write chains must be profitable
    },
    preference_boost: descriptor.preference_weights.income_automation,
    risk_level: chain.risk_level,
  }));
}

export interface SkillCandidate {
  name: string;
  domain: string;
  tools_required: string[];
  evaluation_criteria: {
    testnet_success_rate: number;
    budget_compliance: number;
    profit_positive: boolean;
  };
  preference_boost: number;
  risk_level: "low" | "medium" | "high";
}
