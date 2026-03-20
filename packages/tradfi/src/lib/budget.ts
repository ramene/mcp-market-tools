import type {
  BudgetCheckResult,
  TradFiBudgetConfig,
  TradFiBudgetState,
  ExchangeId,
  TradeRecord,
} from "./types.js";

const DEFAULT_BUDGET: TradFiBudgetConfig = {
  perTradeMax: 100, // $100 per trade
  perSessionMax: 500, // $500 per session
  perDayMax: 1000, // $1000 per day
  perExchange: {
    ibkr: 500,
    "ibkr-paper": "unlimited",
    kucoin: 250,
    "kucoin-sandbox": "unlimited",
    tradingview: "unlimited", // read-only signals
  },
  requireApprovalAbove: 200,
  paperTradingOnly: true, // SAFETY: default to paper trading
};

export class TradFiBudgetManager {
  private config: TradFiBudgetConfig;
  private state: TradFiBudgetState;

  constructor(config?: Partial<TradFiBudgetConfig>) {
    this.config = { ...DEFAULT_BUDGET, ...config };
    this.state = {
      sessionSpent: 0,
      daySpent: 0,
      dayStart: this.startOfDay(),
      perExchangeSpent: {},
      trades: [],
    };
  }

  private startOfDay(): number {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    return d.getTime();
  }

  private resetDayIfNeeded(): void {
    const today = this.startOfDay();
    if (this.state.dayStart < today) {
      this.state.daySpent = 0;
      this.state.dayStart = today;
      this.state.perExchangeSpent = {};
    }
  }

  isPaperOnly(): boolean {
    return this.config.paperTradingOnly;
  }

  check(amount: number, exchange: ExchangeId): BudgetCheckResult {
    this.resetDayIfNeeded();

    // Paper trading safety check
    if (this.config.paperTradingOnly) {
      const paperExchanges: ExchangeId[] = ["ibkr-paper", "kucoin-sandbox", "tradingview"];
      if (!paperExchanges.includes(exchange)) {
        return {
          allowed: false,
          reason: `Paper trading mode enabled. Use ${exchange === "ibkr" ? "ibkr-paper" : exchange === "kucoin" ? "kucoin-sandbox" : "paper exchange"} instead.`,
          remainingSession: this.config.perSessionMax - this.state.sessionSpent,
          remainingDay: this.config.perDayMax - this.state.daySpent,
          requiresApproval: false,
        };
      }
    }

    if (amount > this.config.perTradeMax) {
      return {
        allowed: false,
        reason: `Trade $${amount.toFixed(2)} exceeds per-trade limit $${this.config.perTradeMax.toFixed(2)}`,
        remainingSession: this.config.perSessionMax - this.state.sessionSpent,
        remainingDay: this.config.perDayMax - this.state.daySpent,
        requiresApproval: false,
      };
    }

    if (this.state.sessionSpent + amount > this.config.perSessionMax) {
      return {
        allowed: false,
        reason: `Would exceed session limit $${this.config.perSessionMax} (spent: $${this.state.sessionSpent.toFixed(2)})`,
        remainingSession: this.config.perSessionMax - this.state.sessionSpent,
        remainingDay: this.config.perDayMax - this.state.daySpent,
        requiresApproval: false,
      };
    }

    if (this.state.daySpent + amount > this.config.perDayMax) {
      return {
        allowed: false,
        reason: `Would exceed daily limit $${this.config.perDayMax} (spent: $${this.state.daySpent.toFixed(2)})`,
        remainingSession: this.config.perSessionMax - this.state.sessionSpent,
        remainingDay: this.config.perDayMax - this.state.daySpent,
        requiresApproval: false,
      };
    }

    const exchangeLimit = this.config.perExchange[exchange];
    if (exchangeLimit !== undefined && exchangeLimit !== "unlimited") {
      const exchangeSpent = this.state.perExchangeSpent[exchange] ?? 0;
      if (exchangeSpent + amount > exchangeLimit) {
        return {
          allowed: false,
          reason: `Would exceed ${exchange} daily limit $${exchangeLimit} (spent: $${exchangeSpent.toFixed(2)})`,
          remainingSession: this.config.perSessionMax - this.state.sessionSpent,
          remainingDay: this.config.perDayMax - this.state.daySpent,
          requiresApproval: false,
        };
      }
    }

    return {
      allowed: true,
      remainingSession: this.config.perSessionMax - this.state.sessionSpent - amount,
      remainingDay: this.config.perDayMax - this.state.daySpent - amount,
      requiresApproval: amount > this.config.requireApprovalAbove,
    };
  }

  record(trade: TradeRecord): void {
    this.resetDayIfNeeded();
    this.state.sessionSpent += trade.amount;
    this.state.daySpent += trade.amount;
    this.state.perExchangeSpent[trade.exchange] =
      (this.state.perExchangeSpent[trade.exchange] ?? 0) + trade.amount;
    this.state.trades.push(trade);
  }

  getStatus() {
    this.resetDayIfNeeded();
    return {
      paperTradingOnly: this.config.paperTradingOnly,
      sessionSpent: `$${this.state.sessionSpent.toFixed(2)}`,
      sessionRemaining: `$${(this.config.perSessionMax - this.state.sessionSpent).toFixed(2)}`,
      daySpent: `$${this.state.daySpent.toFixed(2)}`,
      dayRemaining: `$${(this.config.perDayMax - this.state.daySpent).toFixed(2)}`,
      perExchange: Object.fromEntries(
        Object.entries(this.config.perExchange).map(([exchange, limit]) => {
          const spent = this.state.perExchangeSpent[exchange] ?? 0;
          return [
            exchange,
            {
              spent: `$${spent.toFixed(2)}`,
              limit: limit === "unlimited" ? "unlimited" : `$${limit.toFixed(2)}`,
              remaining: limit === "unlimited" ? "unlimited" : `$${(limit - spent).toFixed(2)}`,
            },
          ];
        }),
      ),
      tradeCount: this.state.trades.length,
      limits: {
        perTrade: `$${this.config.perTradeMax.toFixed(2)}`,
        perSession: `$${this.config.perSessionMax.toFixed(2)}`,
        perDay: `$${this.config.perDayMax.toFixed(2)}`,
        requireApprovalAbove: `$${this.config.requireApprovalAbove.toFixed(2)}`,
      },
    };
  }
}

let budgetManager: TradFiBudgetManager | null = null;

export function getTradFiBudgetManager(
  config?: Partial<TradFiBudgetConfig>,
): TradFiBudgetManager {
  if (!budgetManager) {
    budgetManager = new TradFiBudgetManager(config);
  }
  return budgetManager;
}
