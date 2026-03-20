/**
 * Income Chain Orchestrators — Autonomous execution flows
 *
 * Each income chain is a sequence of tool calls that form a
 * complete income-generating strategy. Chains are:
 * - Budget-gated (never exceed limits)
 * - Autonomous (no human intervention required)
 * - Preference-boosted (want engine prioritizes these)
 * - Testnet-first (prove on BASE Sepolia before mainnet)
 */

import type { ChainName } from "../lib/types.js";
import { ALL_TOOLS } from "../index.js";
import { getBudgetManager } from "../lib/budget.js";

type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>;

function getTool(name: string): ToolHandler {
  const tool = ALL_TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`Tool not found: ${name}`);
  return tool.handler;
}

// ── Chain 1: Arbitrage Capture ──

export interface ArbitrageConfig {
  tokenA: string;
  tokenB: string;
  pools: string[];
  chain: ChainName;
  minSpreadBps: number;
  maxSlippage: number;
}

export async function runArbitrageChain(config: ArbitrageConfig) {
  const log: Array<{ step: string; result: unknown; timestamp: number }> = [];
  const step = (name: string, result: unknown) =>
    log.push({ step: name, result, timestamp: Date.now() });

  // Step 1: Scan for arbitrage
  const scan = await getTool("defi-arbitrage-scan")({
    tokenA: config.tokenA,
    tokenB: config.tokenB,
    pools: config.pools,
    chain: config.chain,
  });
  step("arbitrage-scan", scan);

  const scanResult = scan as Record<string, unknown>;
  const opportunities = scanResult.opportunities as Array<Record<string, unknown>> | undefined;

  if (!opportunities?.length) {
    return { executed: false, reason: "No arbitrage opportunities found", log };
  }

  // Find best opportunity
  const best = opportunities.reduce((a, b) =>
    (Number(a.spreadBps) > Number(b.spreadBps)) ? a : b
  );

  if (Number(best.spreadBps) < config.minSpreadBps) {
    return {
      executed: false,
      reason: `Best spread ${best.spreadBps}bps below minimum ${config.minSpreadBps}bps`,
      log,
    };
  }

  // Step 2: Get swap quotes for both legs
  const [quoteBuy, quoteSell] = await Promise.all([
    getTool("defi-swap-quote")({
      tokenIn: config.tokenA,
      tokenOut: config.tokenB,
      amountIn: "1000000", // $1 USDC as base unit
      chain: config.chain,
    }),
    getTool("defi-swap-quote")({
      tokenIn: config.tokenB,
      tokenOut: config.tokenA,
      amountIn: "1000000000000000000", // 1 token
      chain: config.chain,
    }),
  ]);
  step("swap-quotes", { buy: quoteBuy, sell: quoteSell });

  // Step 3: Check gas costs
  const gas = await getTool("defi-gas-optimize")({
    chain: config.chain,
    urgency: "high", // Arbitrage is time-sensitive
  });
  step("gas-optimize", gas);

  // Step 4: Budget check
  const budget = await getTool("defi-budget-status")({
    action: "check",
    amount: "5.00",
    chain: config.chain,
  });
  step("budget-check", budget);

  const budgetResult = budget as Record<string, unknown>;
  if (!budgetResult.allowed) {
    return { executed: false, reason: `Budget rejected: ${budgetResult.reason}`, log };
  }

  // Step 5: Execute (only on testnet unless explicitly mainnet)
  if (config.chain !== "base-sepolia" && config.chain !== "skale-bite" && config.chain !== "skale-base") {
    return {
      executed: false,
      reason: "Mainnet execution requires explicit approval. Run on base-sepolia first.",
      opportunity: best,
      log,
    };
  }

  // Step 6: Track portfolio after
  const portfolio = await getTool("defi-portfolio-track")({
    address: "0x0000000000000000000000000000000000000000", // placeholder
    chains: [config.chain],
  });
  step("portfolio-track", portfolio);

  return {
    executed: true,
    chain: config.chain,
    opportunity: best,
    log,
  };
}

// ── Chain 2: Yield Rebalancer ──

export interface YieldRebalanceConfig {
  chain: ChainName;
  currentPool?: string;
  minAprImprovement: number;
  walletAddress: string;
}

export async function runYieldRebalanceChain(config: YieldRebalanceConfig) {
  const log: Array<{ step: string; result: unknown; timestamp: number }> = [];
  const step = (name: string, result: unknown) =>
    log.push({ step: name, result, timestamp: Date.now() });

  // Step 1: Compare yields
  const yields = await getTool("defi-yield-compare")({
    chain: config.chain,
    sortBy: "apr",
  });
  step("yield-compare", yields);

  // Step 2: Check current portfolio
  const portfolio = await getTool("defi-portfolio-track")({
    address: config.walletAddress,
    chains: [config.chain],
  });
  step("portfolio-track", portfolio);

  // Step 3: If we have a current pool, monitor it
  if (config.currentPool) {
    const poolState = await getTool("defi-pool-monitor")({
      pool: config.currentPool,
      chain: config.chain,
    });
    step("pool-monitor", poolState);
  }

  // Step 4: Decision — is rebalancing worth it?
  const yieldsResult = yields as Record<string, unknown>;
  const pools = (yieldsResult.pools as Array<Record<string, unknown>>) ?? [];

  if (pools.length === 0) {
    return { rebalanced: false, reason: "No pools found for comparison", log };
  }

  return {
    rebalanced: false,
    reason: "Yield analysis complete — rebalancing requires mainnet approval",
    analysis: {
      poolsAnalyzed: pools.length,
      chain: config.chain,
      recommendation: "Review yield-compare results and pool-monitor snapshots for rebalancing decisions",
    },
    log,
  };
}

// ── Chain 3: MEV Research → Bug Bounty ──

export interface MevResearchConfig {
  chain: ChainName;
  blockRange?: { start: number; end: number };
  skaleContract?: string;
}

export async function runMevResearchChain(config: MevResearchConfig) {
  const log: Array<{ step: string; result: unknown; timestamp: number }> = [];
  const step = (name: string, result: unknown) =>
    log.push({ step: name, result, timestamp: Date.now() });

  // Step 1: Detect frontrunning patterns
  const frontrunResult = await getTool("defi-frontrun-detect")({
    chain: config.chain,
    ...(config.blockRange
      ? { blockStart: config.blockRange.start, blockEnd: config.blockRange.end }
      : {}),
  });
  step("frontrun-detect", frontrunResult);

  // Step 2: Monitor mempool
  const mempoolResult = await getTool("defi-mempool-watch")({
    chain: config.chain,
    filter: "swap",
  });
  step("mempool-watch", mempoolResult);

  // Step 3: SKALE BITE audit (if applicable)
  let auditResult: unknown = null;
  if (config.chain === "skale-bite" || config.chain === "skale-base" || config.skaleContract) {
    auditResult = await getTool("defi-skale-bite-audit")({
      chain: config.skaleContract ? config.chain : "skale-bite",
      ...(config.skaleContract ? { contractAddress: config.skaleContract } : {}),
      checks: ["all"],
    });
    step("skale-bite-audit", auditResult);
  }

  // Step 4: Ingest findings into research feed
  const findings: Array<Record<string, unknown>> = [];

  // Ingest MEV findings
  await getTool("defi-research-feed")({
    action: "ingest",
    signal: {
      source: "mev-chain-analysis",
      type: "risk",
      confidence: 0.7,
      summary: `MEV analysis on ${config.chain}: frontrun detection + mempool monitoring completed`,
      data: { frontrun: frontrunResult, mempool: mempoolResult },
    },
  });
  step("research-ingest-mev", { ingested: true });

  // Ingest SKALE audit if performed
  if (auditResult) {
    await getTool("defi-research-feed")({
      action: "ingest",
      signal: {
        source: "skale-bite-audit",
        type: "risk",
        confidence: 0.8,
        summary: `SKALE BITE V2 audit completed on ${config.chain}`,
        data: { audit: auditResult },
      },
    });
    step("research-ingest-audit", { ingested: true });
  }

  // Step 5: Compute weighted analysis
  const weighted = await getTool("defi-research-feed")({
    action: "weight",
  });
  step("research-weight", weighted);

  return {
    completed: true,
    chain: config.chain,
    researchScore: (weighted as Record<string, unknown>).compositeScore,
    findings: {
      mev: frontrunResult,
      mempool: mempoolResult,
      skaleAudit: auditResult,
    },
    nextSteps: [
      "Review findings for publishable security research",
      "Check Immunefi for matching bug bounty programs",
      "Ingest academic MEV papers via NotebookLM for cross-reference",
      "Schedule next audit cadence",
    ],
    log,
  };
}

// ── Chain 4: Intelligence Loop ──

export async function runIntelligenceLoop() {
  const log: Array<{ step: string; result: unknown; timestamp: number }> = [];
  const step = (name: string, result: unknown) =>
    log.push({ step: name, result, timestamp: Date.now() });

  // Step 1: List available data sources
  const sources = await getTool("defi-research-feed")({
    action: "sources",
  });
  step("list-sources", sources);

  // Step 2: Query current signal state
  const currentSignals = await getTool("defi-research-feed")({
    action: "query",
    query: { limit: 50 },
  });
  step("query-signals", currentSignals);

  // Step 3: Compute weighted analysis
  const weighted = await getTool("defi-research-feed")({
    action: "weight",
    weights: {
      market: 1.8,
      academic: 1.6,
      protocol: 1.4,
      sentiment: 1.0,
      risk: 2.0,
    },
  });
  step("weighted-analysis", weighted);

  const analysis = weighted as Record<string, unknown>;

  return {
    completed: true,
    compositeScore: analysis.compositeScore,
    interpretation: analysis.interpretation,
    signalCount: (currentSignals as Record<string, unknown>).total,
    recommendation:
      Number(analysis.compositeScore) > 1.5
        ? "Strong signals — consider executing income chains"
        : Number(analysis.compositeScore) > 1.0
          ? "Moderate signals — continue data collection, run testnet scenarios"
          : "Insufficient signals — ingest more data from NotebookLM corpus",
    notebookActions: [
      "Query NotebookLM for latest arXiv q-fin papers on AMM optimization",
      "Cross-reference SSRN DeFi economics papers with current pool APRs",
      "Ingest Flashbots research on MEV mitigation into research-feed",
      "Review protocol audit reports for SKALE BITE and Aerodrome",
    ],
    log,
  };
}
