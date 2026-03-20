import type {
  BudgetCheckResult,
  BudgetConfig,
  BudgetState,
  ChainName,
  TransactionRecord,
} from "./types.js";
import type { Hash } from "viem";

// ── Default budget (matches plan spec) ──
const USD_DECIMALS = 6n; // Use 6 decimal places for USD (like USDC)
const ONE_USD = 10n ** USD_DECIMALS; // 1_000_000 = $1.00

function usd(dollars: number): bigint {
  return BigInt(Math.round(dollars * Number(ONE_USD)));
}

const DEFAULT_BUDGET: BudgetConfig = {
  perTransactionMax: usd(5),
  perSessionMax: usd(50),
  perDayMax: usd(100),
  perChain: {
    ethereum: usd(50),
    "base-mainnet": usd(50),
    "base-sepolia": "unlimited",
    "skale-bite": "unlimited",
    "skale-base": "unlimited",
  },
  requireApprovalAbove: usd(20),
};

// ── Budget manager ──
export class BudgetManager {
  private config: BudgetConfig;
  private state: BudgetState;

  constructor(config?: Partial<BudgetConfig>) {
    this.config = { ...DEFAULT_BUDGET, ...config };
    this.state = {
      sessionSpent: 0n,
      daySpent: 0n,
      dayStart: this.startOfDay(),
      perChainSpent: {
        ethereum: 0n,
        "base-mainnet": 0n,
        "base-sepolia": 0n,
        "skale-bite": 0n,
        "skale-base": 0n,
      },
      transactions: [],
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
      this.state.daySpent = 0n;
      this.state.dayStart = today;
      for (const chain of Object.keys(this.state.perChainSpent) as ChainName[]) {
        this.state.perChainSpent[chain] = 0n;
      }
    }
  }

  check(amount: bigint, chain: ChainName): BudgetCheckResult {
    this.resetDayIfNeeded();

    // Check per-transaction limit
    if (amount > this.config.perTransactionMax) {
      return {
        allowed: false,
        reason: `Transaction $${this.formatUsd(amount)} exceeds per-tx limit $${this.formatUsd(this.config.perTransactionMax)}`,
        remainingSession: this.config.perSessionMax - this.state.sessionSpent,
        remainingDay: this.config.perDayMax - this.state.daySpent,
        requiresApproval: false,
      };
    }

    // Check per-session limit
    if (this.state.sessionSpent + amount > this.config.perSessionMax) {
      return {
        allowed: false,
        reason: `Would exceed session limit $${this.formatUsd(this.config.perSessionMax)} (spent: $${this.formatUsd(this.state.sessionSpent)})`,
        remainingSession: this.config.perSessionMax - this.state.sessionSpent,
        remainingDay: this.config.perDayMax - this.state.daySpent,
        requiresApproval: false,
      };
    }

    // Check per-day limit
    if (this.state.daySpent + amount > this.config.perDayMax) {
      return {
        allowed: false,
        reason: `Would exceed daily limit $${this.formatUsd(this.config.perDayMax)} (spent: $${this.formatUsd(this.state.daySpent)})`,
        remainingSession: this.config.perSessionMax - this.state.sessionSpent,
        remainingDay: this.config.perDayMax - this.state.daySpent,
        requiresApproval: false,
      };
    }

    // Check per-chain limit
    const chainLimit = this.config.perChain[chain];
    if (chainLimit !== "unlimited") {
      const chainSpent = this.state.perChainSpent[chain] ?? 0n;
      if (chainSpent + amount > chainLimit) {
        return {
          allowed: false,
          reason: `Would exceed ${chain} daily limit $${this.formatUsd(chainLimit)} (spent: $${this.formatUsd(chainSpent)})`,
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

  record(tx: TransactionRecord): void {
    this.resetDayIfNeeded();
    this.state.sessionSpent += tx.amount;
    this.state.daySpent += tx.amount;
    this.state.perChainSpent[tx.chain] =
      (this.state.perChainSpent[tx.chain] ?? 0n) + tx.amount;
    this.state.transactions.push(tx);
  }

  getStatus() {
    this.resetDayIfNeeded();
    return {
      sessionSpent: this.formatUsd(this.state.sessionSpent),
      sessionRemaining: this.formatUsd(
        this.config.perSessionMax - this.state.sessionSpent,
      ),
      daySpent: this.formatUsd(this.state.daySpent),
      dayRemaining: this.formatUsd(
        this.config.perDayMax - this.state.daySpent,
      ),
      perChain: Object.fromEntries(
        Object.entries(this.state.perChainSpent).map(([chain, spent]) => {
          const limit = this.config.perChain[chain as ChainName];
          return [
            chain,
            {
              spent: this.formatUsd(spent),
              limit: limit === "unlimited" ? "unlimited" : this.formatUsd(limit),
              remaining:
                limit === "unlimited"
                  ? "unlimited"
                  : this.formatUsd(limit - spent),
            },
          ];
        }),
      ),
      transactionCount: this.state.transactions.length,
      limits: {
        perTransaction: this.formatUsd(this.config.perTransactionMax),
        perSession: this.formatUsd(this.config.perSessionMax),
        perDay: this.formatUsd(this.config.perDayMax),
        requireApprovalAbove: this.formatUsd(this.config.requireApprovalAbove),
      },
    };
  }

  private formatUsd(amount: bigint): string {
    const dollars = Number(amount) / Number(ONE_USD);
    return `$${dollars.toFixed(2)}`;
  }
}

// ── Singleton ──
let budgetManager: BudgetManager | null = null;

export function getBudgetManager(config?: Partial<BudgetConfig>): BudgetManager {
  if (!budgetManager) {
    budgetManager = new BudgetManager(config);
  }
  return budgetManager;
}
