// ── Exchange types ──
export type ExchangeId =
  | "ibkr"
  | "ibkr-paper"
  | "kucoin"
  | "kucoin-sandbox"
  | "tradingview";

export type AssetClass =
  | "equity"
  | "option"
  | "forex"
  | "crypto"
  | "future"
  | "etf";

export type MarketDataSource =
  | "tradingview"
  | "ibkr"
  | "kucoin"
  | "polygon"
  | "alpha-vantage"
  | "fred"
  | "sec-edgar"
  | "coingecko"
  | "defillama";

// ── Price/Quote types ──
export interface PriceQuote {
  symbol: string;
  source: MarketDataSource;
  bid: number;
  ask: number;
  last: number;
  volume: number;
  timestamp: number;
  assetClass: AssetClass;
}

export interface ArbitrageOpportunity {
  symbol: string;
  buyExchange: ExchangeId | string;
  sellExchange: ExchangeId | string;
  buyPrice: number;
  sellPrice: number;
  spreadBps: number;
  spreadPct: number;
  estimatedProfit: number;
  estimatedCosts: number;
  netProfit: number;
  confidence: number;
  timestamp: number;
  assetClass: AssetClass;
}

// ── Order types ──
export type OrderSide = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop" | "stop_limit";
export type OrderStatus = "pending" | "filled" | "partial" | "cancelled" | "rejected";

export interface Order {
  id: string;
  exchange: ExchangeId;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price?: number;
  status: OrderStatus;
  filledQuantity: number;
  avgFillPrice: number;
  timestamp: number;
  paper: boolean;
}

// ── Portfolio types ──
export interface Position {
  symbol: string;
  exchange: ExchangeId;
  quantity: number;
  avgCost: number;
  currentPrice: number;
  unrealizedPnl: number;
  realizedPnl: number;
  assetClass: AssetClass;
}

// ── Market data types ──
export interface OHLCV {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TechnicalSignal {
  indicator: string;
  value: number;
  signal: "bullish" | "bearish" | "neutral";
  strength: number; // 0-1
  timeframe: string;
  timestamp: number;
}

// ── Research/macro types ──
export interface MacroDataPoint {
  series: string;
  value: number;
  date: string;
  source: "fred" | "sec-edgar" | "custom";
  description: string;
}

export interface SECFiling {
  cik: string;
  company: string;
  form: string;
  date: string;
  url: string;
  description: string;
}

// ── Budget types (mirrors DeFi package) ──
export interface TradFiBudgetConfig {
  perTradeMax: number; // USD
  perSessionMax: number;
  perDayMax: number;
  perExchange: Record<string, number | "unlimited">;
  requireApprovalAbove: number;
  paperTradingOnly: boolean; // Safety: start paper-only
}

export interface TradFiBudgetState {
  sessionSpent: number;
  daySpent: number;
  dayStart: number;
  perExchangeSpent: Record<string, number>;
  trades: TradeRecord[];
}

export interface TradeRecord {
  orderId: string;
  exchange: ExchangeId;
  symbol: string;
  side: OrderSide;
  amount: number; // USD value
  timestamp: number;
  paper: boolean;
}

export interface BudgetCheckResult {
  allowed: boolean;
  reason?: string;
  remainingSession: number;
  remainingDay: number;
  requiresApproval: boolean;
}

// ── Tool definition (same interface as DeFi package) ──
export interface TradFiToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}
