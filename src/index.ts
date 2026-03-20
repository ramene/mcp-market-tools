import type { DefiToolDefinition } from "./lib/types.js";

// ── Phase 1: Read-only tools ──
import { chainInfoTool } from "./tools/chain-info.js";
import { walletBalanceTool } from "./tools/wallet-balance.js";
import { tokenInfoTool } from "./tools/token-info.js";
import { poolInfoTool } from "./tools/pool-info.js";
import { budgetGateTool } from "./tools/budget-gate.js";

// ── Phase 2: AMM tools ──
import { swapQuoteTool } from "./tools/swap-quote.js";
import { swapExecuteTool } from "./tools/swap-execute.js";
import { poolMonitorTool } from "./tools/pool-monitor.js";
import { liquidityAddTool } from "./tools/liquidity-add.js";
import { liquidityRemoveTool } from "./tools/liquidity-remove.js";
import { yieldCompareTool } from "./tools/yield-compare.js";

// ── Phase 3: MEV Research tools ──
import { txAnalyzeTool } from "./tools/tx-analyze.js";
import { frontrunDetectTool } from "./tools/frontrun-detect.js";
import { mempoolWatchTool } from "./tools/mempool-watch.js";
import { arbitrageScanTool } from "./tools/arbitrage-scan.js";
import { gasOptimizeTool } from "./tools/gas-optimize.js";
import { portfolioTrackTool } from "./tools/portfolio-track.js";
import { tokenDeployTool } from "./tools/token-deploy.js";
import { skaleBiteAuditTool } from "./tools/skale-bite-audit.js";

// ── Research Intelligence layer ──
import { researchFeedTool } from "./tools/research-feed.js";

// ── Tool registry ──
export const ALL_TOOLS: DefiToolDefinition[] = [
  // Phase 1: Read-only
  chainInfoTool,
  walletBalanceTool,
  tokenInfoTool,
  poolInfoTool,
  budgetGateTool,

  // Phase 2: AMM
  swapQuoteTool,
  swapExecuteTool,
  poolMonitorTool,
  liquidityAddTool,
  liquidityRemoveTool,
  yieldCompareTool,

  // Phase 3: MEV Research
  txAnalyzeTool,
  frontrunDetectTool,
  mempoolWatchTool,
  arbitrageScanTool,
  gasOptimizeTool,
  portfolioTrackTool,
  tokenDeployTool,
  skaleBiteAuditTool,

  // Research Intelligence
  researchFeedTool,
];

export { setGlobalClientConfig } from "./lib/client.js";
export { getBudgetManager } from "./lib/budget.js";
export { initWallet } from "./lib/wallet.js";
export type { DefiToolDefinition, ChainName } from "./lib/types.js";

// ── Phase 4: Want Engine Integration ──
export { DEFI_DOMAIN, computeWantScore, generateSkillCandidates } from "./integration/want-engine.js";
export { generateRegistration, generateDiagnostic } from "./integration/mcp-registration.js";

// ── Phase 5: Income Chain Orchestrators ──
export {
  runArbitrageChain,
  runYieldRebalanceChain,
  runMevResearchChain,
  runIntelligenceLoop,
} from "./integration/income-chains.js";
export type { ArbitrageConfig, YieldRebalanceConfig, MevResearchConfig } from "./integration/income-chains.js";
