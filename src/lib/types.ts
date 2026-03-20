import type { Address, Hash, Hex } from "viem";

// ── Chain identifiers ──
export type ChainId = 1 | 8453 | 84532 | 103698795 | 1187947933;

export type ChainName =
  | "ethereum"
  | "base-mainnet"
  | "base-sepolia"
  | "skale-bite"
  | "skale-base";

// ── Provider types ──
export type ProviderName = "alchemy" | "infura" | "direct";

export interface ProviderConfig {
  name: ProviderName;
  apiKey?: string;
  chains: ChainName[];
}

export interface RpcProviderResult {
  url: string;
  provider: ProviderName;
  chain: ChainName;
}

// ── Budget types ──
export interface BudgetConfig {
  perTransactionMax: bigint;
  perSessionMax: bigint;
  perDayMax: bigint;
  perChain: Record<ChainName, bigint | "unlimited">;
  requireApprovalAbove: bigint;
}

export interface BudgetState {
  sessionSpent: bigint;
  daySpent: bigint;
  dayStart: number;
  perChainSpent: Record<ChainName, bigint>;
  transactions: TransactionRecord[];
}

export interface TransactionRecord {
  hash: Hash;
  chain: ChainName;
  amount: bigint;
  timestamp: number;
  description: string;
}

export interface BudgetCheckResult {
  allowed: boolean;
  reason?: string;
  remainingSession: bigint;
  remainingDay: bigint;
  requiresApproval: boolean;
}

// ── Tool result types ──
export interface ChainInfo {
  chain: ChainName;
  chainId: ChainId;
  blockNumber: bigint;
  gasPrice: bigint;
  baseFee?: bigint;
  latency: number;
}

export interface TokenBalance {
  address: Address;
  chain: ChainName;
  nativeBalance: bigint;
  tokens: Array<{
    address: Address;
    symbol: string;
    decimals: number;
    balance: bigint;
  }>;
}

export interface TokenInfo {
  address: Address;
  name: string;
  symbol: string;
  decimals: number;
  totalSupply: bigint;
  chain: ChainName;
}

export interface PoolInfo {
  address: Address;
  dex: string;
  token0: { address: Address; symbol: string; decimals: number };
  token1: { address: Address; symbol: string; decimals: number };
  reserve0: bigint;
  reserve1: bigint;
  tvl?: string;
  volume24h?: string;
  fee: number;
  chain: ChainName;
}

export interface SwapQuote {
  dex: string;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOut: bigint;
  priceImpact: number;
  route: Address[];
  gas: bigint;
  chain: ChainName;
}

export interface SwapResult {
  hash: Hash;
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  amountOut: bigint;
  gasUsed: bigint;
  chain: ChainName;
}

export interface MevPattern {
  type: "sandwich" | "frontrun" | "backrun" | "arbitrage" | "liquidation";
  confidence: number;
  transactions: Hash[];
  profitEstimate?: bigint;
  details: string;
}

export interface ArbitrageOpportunity {
  tokenA: Address;
  tokenB: Address;
  dexBuy: string;
  dexSell: string;
  priceBuy: bigint;
  priceSell: bigint;
  profitBps: number;
  chain: ChainName;
}

export interface YieldOpportunity {
  protocol: string;
  pool: string;
  token0: string;
  token1: string;
  apr: number;
  tvl: string;
  chain: ChainName;
  risk: "low" | "medium" | "high";
}

// ── Wallet types ──
export interface WalletConfig {
  type: "local" | "cdp";
  privateKey?: Hex;
  cdpApiKey?: string;
  cdpWalletId?: string;
}

// ── Tool registration ──
export interface DefiToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>) => Promise<unknown>;
}
