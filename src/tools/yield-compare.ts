import { z } from "zod";
import { type Address, formatUnits, parseAbi } from "viem";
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

// Well-known Aerodrome pools on BASE
const AERODROME_POOLS: Array<{
  address: Address;
  label: string;
  stable: boolean;
  feeRate: number; // basis points
}> = [
  {
    address: "0xB4885Bc63399BF5518b994c1d0C153334Ee579D0" as Address,
    label: "WETH/USDbC (volatile)",
    stable: false,
    feeRate: 30, // 0.30%
  },
  {
    address: "0x6cDcb1C4A4D1C3C6d054b27AC5B77e89eAFb971d" as Address,
    label: "USDC/USDbC (stable)",
    stable: true,
    feeRate: 5, // 0.05%
  },
  {
    address: "0xcDAC0d6c6C59727a65F871236188350531885C43" as Address,
    label: "WETH/USDC (volatile)",
    stable: false,
    feeRate: 30,
  },
  {
    address: "0x667002F9DC61ebcBA8Ee1Cbeb2ad04060388f223" as Address,
    label: "AERO/WETH (volatile)",
    stable: false,
    feeRate: 30,
  },
  {
    address: "0x2223F9FE624F69Da4D8256A7bCc9104FBA7F8f75" as Address,
    label: "USDC/DAI (stable)",
    stable: true,
    feeRate: 5,
  },
];

const inputSchema = {
  type: "object" as const,
  properties: {
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
    minTvl: {
      type: "number",
      description: "Minimum TVL in USD to include. Defaults to 0.",
    },
    sortBy: {
      type: "string",
      enum: ["apr", "tvl"],
      description: "Sort results by 'apr' or 'tvl'. Defaults to apr.",
    },
  },
};

const schema = z.object({
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  minTvl: z.number().min(0).default(0),
  sortBy: z.enum(["apr", "tvl"]).default("apr"),
});

interface PoolYield {
  pool: string;
  label: string;
  token0: { address: string; symbol: string };
  token1: { address: string; symbol: string };
  reserve0: string;
  reserve1: string;
  tvlEstimate: number;
  feeRate: string;
  aprEstimate: number;
  stable: boolean;
  risk: "low" | "medium" | "high";
}

async function handler(args: Record<string, unknown>) {
  const { chain, minTvl, sortBy } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);

  if (chainName !== "base-mainnet") {
    return {
      error: `Yield comparison currently supports base-mainnet only. Got: ${chainName}`,
      hint: "Aerodrome pools are tracked on Base. Support for other chains coming soon.",
    };
  }

  const results: PoolYield[] = [];

  // Query each known pool in parallel
  const poolData = await Promise.allSettled(
    AERODROME_POOLS.map(async (poolDef) => {
      const [token0Addr, token1Addr, reserves, totalSupply] = await Promise.all([
        client.readContract({ address: poolDef.address, abi: PAIR_ABI, functionName: "token0" }),
        client.readContract({ address: poolDef.address, abi: PAIR_ABI, functionName: "token1" }),
        client.readContract({ address: poolDef.address, abi: PAIR_ABI, functionName: "getReserves" }),
        client.readContract({ address: poolDef.address, abi: PAIR_ABI, functionName: "totalSupply" }),
      ]);

      const [symbol0, decimals0, symbol1, decimals1] = await Promise.all([
        client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
        client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
        client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
        client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
      ]);

      const [reserve0, reserve1] = [reserves[0], reserves[1]];
      const r0 = Number(formatUnits(reserve0, decimals0));
      const r1 = Number(formatUnits(reserve1, decimals1));

      // Estimate TVL in USD (simplified: assume stablecoins = $1, ETH pools use reserve * 2)
      // This is a rough heuristic; a production system would use price oracles
      let tvlEstimate: number;
      const isStablePair =
        ["USDC", "USDbC", "DAI", "USDT"].includes(symbol0) &&
        ["USDC", "USDbC", "DAI", "USDT"].includes(symbol1);

      if (isStablePair) {
        tvlEstimate = r0 + r1;
      } else {
        // For mixed pairs, assume the stablecoin side represents half the TVL
        const stableSide = ["USDC", "USDbC", "DAI", "USDT"].includes(symbol0) ? r0 : r1;
        tvlEstimate = stableSide > 0 ? stableSide * 2 : (r0 + r1); // fallback if no stable
      }

      // Estimate APR from fee rate and TVL
      // APR = (daily_volume * fee_rate * 365) / TVL
      // We approximate daily volume as ~10-30% of TVL for active pools (conservative: 10%)
      const dailyVolumeEstimate = tvlEstimate * 0.1;
      const dailyFees = dailyVolumeEstimate * (poolDef.feeRate / 10000);
      const annualFees = dailyFees * 365;
      const aprEstimate = tvlEstimate > 0 ? (annualFees / tvlEstimate) * 100 : 0;

      // Risk assessment
      let risk: "low" | "medium" | "high";
      if (poolDef.stable && tvlEstimate > 1_000_000) {
        risk = "low";
      } else if (tvlEstimate > 500_000) {
        risk = "medium";
      } else {
        risk = "high";
      }

      return {
        pool: poolDef.address,
        label: poolDef.label,
        token0: { address: token0Addr, symbol: symbol0 },
        token1: { address: token1Addr, symbol: symbol1 },
        reserve0: formatUnits(reserve0, decimals0),
        reserve1: formatUnits(reserve1, decimals1),
        tvlEstimate,
        feeRate: `${poolDef.feeRate / 100}%`,
        aprEstimate: Math.round(aprEstimate * 100) / 100,
        stable: poolDef.stable,
        risk,
      };
    }),
  );

  for (const result of poolData) {
    if (result.status === "fulfilled") {
      if (result.value.tvlEstimate >= minTvl) {
        results.push(result.value);
      }
    }
  }

  // Sort results
  if (sortBy === "apr") {
    results.sort((a, b) => b.aprEstimate - a.aprEstimate);
  } else {
    results.sort((a, b) => b.tvlEstimate - a.tvlEstimate);
  }

  return {
    chain: chainName,
    protocol: "Aerodrome",
    poolsQueried: AERODROME_POOLS.length,
    poolsReturned: results.length,
    sortedBy: sortBy,
    minTvl,
    pools: results.map((p) => ({
      ...p,
      tvlEstimate: `$${p.tvlEstimate.toLocaleString("en-US", { maximumFractionDigits: 0 })}`,
      aprEstimate: `${p.aprEstimate}%`,
    })),
    disclaimer:
      "APR estimates are approximate, based on fee rates and estimated daily volume (~10% of TVL). Actual APR varies with trading volume, AERO rewards, and market conditions.",
  };
}

export const yieldCompareTool: DefiToolDefinition = {
  name: "defi-yield-compare",
  description:
    "Compare yield opportunities across known Aerodrome pools on Base. Shows estimated APR, TVL, fee rates, and risk level. Read-only.",
  inputSchema,
  handler,
};
