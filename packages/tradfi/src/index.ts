import type { TradFiToolDefinition } from "./lib/types.js";

// ── Tools ──
import { priceFeedTool } from "./tools/price-feed.js";
import { arbScannerTool } from "./tools/arb-scanner.js";
import { paperTradeTool } from "./tools/paper-trade.js";
import { macroFeedTool } from "./tools/macro-feed.js";
import { budgetStatusTool } from "./tools/budget-status.js";
import { signalAggregatorTool } from "./tools/signal-aggregator.js";

export const ALL_TOOLS: TradFiToolDefinition[] = [
  priceFeedTool,
  arbScannerTool,
  paperTradeTool,
  macroFeedTool,
  budgetStatusTool,
  signalAggregatorTool,
];

export { getTradFiBudgetManager } from "./lib/budget.js";
export type { TradFiToolDefinition, ExchangeId, AssetClass } from "./lib/types.js";
