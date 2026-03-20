import { z } from "zod";
import { type Address, isAddress, formatUnits, parseAbi } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const PAIR_ABI = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112, uint112, uint32)",
  "function totalSupply() view returns (uint256)",
]);

const ERC20_MINIMAL = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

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

  const timestamp = Date.now();

  // Read pool state
  const [token0Addr, token1Addr, reserves, totalSupply, blockNumber] = await Promise.all([
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token0" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token1" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "getReserves" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "totalSupply" }),
    client.getBlockNumber(),
  ]);

  // Read token metadata
  const [symbol0, decimals0, symbol1, decimals1] = await Promise.all([
    client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
    client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
  ]);

  const [reserve0, reserve1, blockTimestampLast] = [reserves[0], reserves[1], reserves[2]];

  const reserve0Formatted = formatUnits(reserve0, decimals0);
  const reserve1Formatted = formatUnits(reserve1, decimals1);

  const price0Per1 = Number(reserve0Formatted) / Number(reserve1Formatted);
  const price1Per0 = Number(reserve1Formatted) / Number(reserve0Formatted);

  return {
    snapshot: {
      pool: poolAddr,
      chain: chainName,
      timestamp,
      timestampISO: new Date(timestamp).toISOString(),
      blockNumber: blockNumber.toString(),
      blockTimestampLast,
    },
    token0: {
      address: token0Addr,
      symbol: symbol0,
      decimals: decimals0,
      reserve: reserve0.toString(),
      reserveFormatted: reserve0Formatted,
    },
    token1: {
      address: token1Addr,
      symbol: symbol1,
      decimals: decimals1,
      reserve: reserve1.toString(),
      reserveFormatted: reserve1Formatted,
    },
    price: {
      [`${symbol0}Per${symbol1}`]: price0Per1,
      [`${symbol1}Per${symbol0}`]: price1Per0,
    },
    totalSupply: totalSupply.toString(),
    usage:
      "Store this snapshot and call again later to compare reserves, price changes, and LP supply over time.",
  };
}

export const poolMonitorTool: DefiToolDefinition = {
  name: "defi-pool-monitor",
  description:
    "Take a snapshot of AMM pool state (reserves, price, total supply) with timestamp. Use to track pool changes over time by comparing sequential snapshots. Read-only.",
  inputSchema,
  handler,
};
