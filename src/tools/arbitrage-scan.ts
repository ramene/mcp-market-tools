import { z } from "zod";
import { type Address, isAddress, formatUnits, parseAbi } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES, TOKENS } from "../lib/chains.js";
import type {
  ChainName,
  DefiToolDefinition,
  ArbitrageOpportunity,
} from "../lib/types.js";

const PAIR_ABI = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112, uint112, uint32)",
]);

const ERC20_MINIMAL = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

const inputSchema = {
  type: "object" as const,
  properties: {
    tokenA: {
      type: "string",
      description:
        "First token address (0x...) or symbol (USDC, WETH)",
    },
    tokenB: {
      type: "string",
      description:
        "Second token address (0x...) or symbol (USDC, WETH)",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
    pools: {
      type: "array",
      items: { type: "string" },
      description:
        "Array of pool/pair addresses to compare prices across. Minimum 2 pools.",
    },
  },
  required: ["tokenA", "tokenB", "pools"],
};

const schema = z.object({
  tokenA: z.string(),
  tokenB: z.string(),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  pools: z
    .array(z.string().refine(isAddress, "Invalid pool address"))
    .min(2, "At least 2 pools required for comparison"),
});

function resolveToken(token: string, chain: ChainName): Address | null {
  if (isAddress(token)) return token;
  return TOKENS[token.toUpperCase()]?.[chain] ?? null;
}

interface PoolPrice {
  pool: Address;
  token0: Address;
  token1: Address;
  reserve0: bigint;
  reserve1: bigint;
  decimals0: number;
  decimals1: number;
  symbol0: string;
  symbol1: string;
  // Price of tokenA in terms of tokenB
  price: number;
  priceRaw: bigint;
  dex: string;
  error?: string;
}

async function handler(args: Record<string, unknown>) {
  const { tokenA, tokenB, chain, pools } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);

  const tokenAAddr = resolveToken(tokenA, chainName);
  const tokenBAddr = resolveToken(tokenB, chainName);

  if (!tokenAAddr) {
    return { error: `Cannot resolve tokenA "${tokenA}" on ${chainName}` };
  }
  if (!tokenBAddr) {
    return { error: `Cannot resolve tokenB "${tokenB}" on ${chainName}` };
  }

  // Fetch pool data in parallel
  const poolPrices: PoolPrice[] = await Promise.all(
    pools.map(async (poolAddr) => {
      const pool = poolAddr as Address;
      try {
        const [token0, token1, reserves] = await Promise.all([
          client.readContract({
            address: pool,
            abi: PAIR_ABI,
            functionName: "token0",
          }),
          client.readContract({
            address: pool,
            abi: PAIR_ABI,
            functionName: "token1",
          }),
          client.readContract({
            address: pool,
            abi: PAIR_ABI,
            functionName: "getReserves",
          }),
        ]);

        const [symbol0, decimals0, symbol1, decimals1] = await Promise.all([
          client.readContract({
            address: token0,
            abi: ERC20_MINIMAL,
            functionName: "symbol",
          }),
          client.readContract({
            address: token0,
            abi: ERC20_MINIMAL,
            functionName: "decimals",
          }),
          client.readContract({
            address: token1,
            abi: ERC20_MINIMAL,
            functionName: "symbol",
          }),
          client.readContract({
            address: token1,
            abi: ERC20_MINIMAL,
            functionName: "decimals",
          }),
        ]);

        const reserve0 = reserves[0];
        const reserve1 = reserves[1];

        // Determine which reserve corresponds to tokenA and tokenB
        const t0Lower = token0.toLowerCase();
        const aLower = tokenAAddr.toLowerCase();

        let price: number;
        if (t0Lower === aLower) {
          // token0 is tokenA, price = reserve1/reserve0 (adjusted for decimals)
          price =
            Number(formatUnits(reserve1, decimals1)) /
            Number(formatUnits(reserve0, decimals0));
        } else {
          // token1 is tokenA, price = reserve0/reserve1 (adjusted for decimals)
          price =
            Number(formatUnits(reserve0, decimals0)) /
            Number(formatUnits(reserve1, decimals1));
        }

        return {
          pool,
          token0,
          token1,
          reserve0,
          reserve1,
          decimals0,
          decimals1,
          symbol0,
          symbol1,
          price,
          priceRaw: reserve0, // simplified
          dex: `pool:${pool.slice(0, 10)}`,
        } as PoolPrice;
      } catch (e) {
        return {
          pool,
          token0: "0x" as Address,
          token1: "0x" as Address,
          reserve0: 0n,
          reserve1: 0n,
          decimals0: 18,
          decimals1: 18,
          symbol0: "?",
          symbol1: "?",
          price: 0,
          priceRaw: 0n,
          dex: "unknown",
          error: e instanceof Error ? e.message : String(e),
        } as PoolPrice;
      }
    }),
  );

  // Filter out failed pools
  const validPools = poolPrices.filter((p) => !p.error && p.price > 0);
  const failedPools = poolPrices.filter((p) => p.error);

  if (validPools.length < 2) {
    return {
      error: "Need at least 2 valid pools to compare prices",
      failedPools: failedPools.map((p) => ({
        pool: p.pool,
        error: p.error,
      })),
    };
  }

  // Find best buy (lowest price) and best sell (highest price)
  let bestBuy = validPools[0];
  let bestSell = validPools[0];

  for (const pool of validPools) {
    if (pool.price < bestBuy.price) bestBuy = pool;
    if (pool.price > bestSell.price) bestSell = pool;
  }

  // Calculate spread in basis points
  const spreadBps = Math.round(
    ((bestSell.price - bestBuy.price) / bestBuy.price) * 10000,
  );

  const opportunities: ArbitrageOpportunity[] = [];
  if (spreadBps > 0) {
    opportunities.push({
      tokenA: tokenAAddr,
      tokenB: tokenBAddr,
      dexBuy: bestBuy.dex,
      dexSell: bestSell.dex,
      priceBuy: BigInt(Math.round(bestBuy.price * 1e18)),
      priceSell: BigInt(Math.round(bestSell.price * 1e18)),
      profitBps: spreadBps,
      chain: chainName,
    });
  }

  return {
    chain: chainName,
    tokenA: tokenAAddr,
    tokenB: tokenBAddr,
    poolCount: validPools.length,
    prices: validPools.map((p) => ({
      pool: p.pool,
      dex: p.dex,
      price: p.price,
      reserve0: p.reserve0.toString(),
      reserve1: p.reserve1.toString(),
      pair: `${p.symbol0}/${p.symbol1}`,
    })),
    bestBuy: {
      pool: bestBuy.pool,
      price: bestBuy.price,
    },
    bestSell: {
      pool: bestSell.pool,
      price: bestSell.price,
    },
    spreadBps,
    spreadPercent: `${(spreadBps / 100).toFixed(2)}%`,
    profitable: spreadBps > 30, // >0.3% to cover gas + slippage
    opportunities: opportunities.map((o) => ({
      ...o,
      priceBuy: o.priceBuy.toString(),
      priceSell: o.priceSell.toString(),
    })),
    failedPools: failedPools.map((p) => ({
      pool: p.pool,
      error: p.error,
    })),
    note: "Spread calculation is pre-fees and pre-slippage. Account for swap fees (typically 0.3%), gas costs, and price impact before execution.",
  };
}

export const arbitrageScanTool: DefiToolDefinition = {
  name: "defi-arbitrage-scan",
  description:
    "Scan for cross-DEX price discrepancies between pools. Compares prices across provided pool addresses and calculates spread in basis points. Read-only.",
  inputSchema,
  handler,
};
