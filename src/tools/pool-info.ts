import { z } from "zod";
import { type Address, isAddress, formatUnits, parseAbi } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

// Uniswap V2 / Aerodrome pool ABI (common interface)
const PAIR_ABI = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112, uint112, uint32)",
  "function totalSupply() view returns (uint256)",
  "function factory() view returns (address)",
]);

const ERC20_MINIMAL = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

// Aerodrome factory on BASE
const AERODROME_FACTORY = "0x420DD381b31aEf6683db6B902084cB0FFECe40Da" as Address;

const inputSchema = {
  type: "object" as const,
  properties: {
    pool: {
      type: "string",
      description: "Pool/pair contract address (0x...)",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
  },
  required: ["pool"],
};

const schema = z.object({
  pool: z.string().refine(isAddress, "Invalid pool address"),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

async function handler(args: Record<string, unknown>) {
  const { pool, chain } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);
  const poolAddr = pool as Address;

  // Read pool data
  const [token0Addr, token1Addr, reserves, totalSupply] = await Promise.all([
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token0" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token1" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "getReserves" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "totalSupply" }),
  ]);

  // Read token metadata
  const [symbol0, decimals0, symbol1, decimals1] = await Promise.all([
    client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
    client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
  ]);

  const [reserve0, reserve1] = [reserves[0], reserves[1]];

  // Detect DEX
  let dex = "Unknown";
  try {
    const factory = await client.readContract({
      address: poolAddr,
      abi: PAIR_ABI,
      functionName: "factory",
    });
    if (factory.toLowerCase() === AERODROME_FACTORY.toLowerCase()) {
      dex = "Aerodrome";
    }
  } catch {
    // factory() not available on all pools
  }

  return {
    pool: poolAddr,
    dex,
    chain: chainName,
    token0: {
      address: token0Addr,
      symbol: symbol0,
      decimals: decimals0,
      reserve: reserve0.toString(),
      reserveFormatted: formatUnits(reserve0, decimals0),
    },
    token1: {
      address: token1Addr,
      symbol: symbol1,
      decimals: decimals1,
      reserve: reserve1.toString(),
      reserveFormatted: formatUnits(reserve1, decimals1),
    },
    totalSupply: totalSupply.toString(),
    price: {
      token0PerToken1:
        Number(formatUnits(reserve0, decimals0)) /
        Number(formatUnits(reserve1, decimals1)),
      token1PerToken0:
        Number(formatUnits(reserve1, decimals1)) /
        Number(formatUnits(reserve0, decimals0)),
    },
  };
}

export const poolInfoTool: DefiToolDefinition = {
  name: "defi-pool-info",
  description:
    "Get AMM pool data: token pair, reserves, prices, total supply. Works with Aerodrome, Uniswap V2-style pools.",
  inputSchema,
  handler,
};
