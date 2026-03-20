import { z } from "zod";
import { type Address, isAddress, formatUnits, parseAbi, parseUnits } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES, TOKENS } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

// Router ABIs for getAmountsOut
const UNISWAP_V2_ROUTER_ABI = parseAbi([
  "function getAmountsOut(uint amountIn, address[] calldata path) view returns (uint[] memory amounts)",
  "function factory() view returns (address)",
  "function WETH() view returns (address)",
]);

const AERODROME_ROUTER_ABI = parseAbi([
  "function getAmountsOut(uint amountIn, (address from, address to, bool stable, address factory)[] calldata routes) view returns (uint[] memory amounts)",
  "function defaultFactory() view returns (address)",
]);

// Well-known router addresses
const AERODROME_ROUTER = "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43" as Address;
const AERODROME_FACTORY = "0x420DD381b31aEf6683db6B902084cB0FFECe40Da" as Address;
const UNISWAP_V2_ROUTER = "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D" as Address;

const ERC20_MINIMAL = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

const inputSchema = {
  type: "object" as const,
  properties: {
    tokenIn: {
      type: "string",
      description: "Input token address (0x...) or symbol (USDC, WETH)",
    },
    tokenOut: {
      type: "string",
      description: "Output token address (0x...) or symbol (USDC, WETH)",
    },
    amountIn: {
      type: "string",
      description: "Amount of input token (human-readable, e.g. '1.0' for 1 WETH)",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
    dex: {
      type: "string",
      enum: ["aerodrome", "uniswap"],
      description: "DEX to use: aerodrome (Base) or uniswap (Ethereum). Defaults to aerodrome.",
    },
  },
  required: ["tokenIn", "tokenOut", "amountIn"],
};

const schema = z.object({
  tokenIn: z.string(),
  tokenOut: z.string(),
  amountIn: z.string(),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  dex: z.enum(["aerodrome", "uniswap"]).default("aerodrome"),
});

function resolveToken(token: string, chain: ChainName): Address | null {
  if (isAddress(token)) return token;
  const upper = token.toUpperCase();
  return TOKENS[upper]?.[chain] ?? null;
}

async function handler(args: Record<string, unknown>) {
  const { tokenIn, tokenOut, amountIn, chain, dex } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);

  const tokenInAddr = resolveToken(tokenIn, chainName);
  const tokenOutAddr = resolveToken(tokenOut, chainName);

  if (!tokenInAddr) return { error: `Cannot resolve tokenIn '${tokenIn}' on ${chainName}` };
  if (!tokenOutAddr) return { error: `Cannot resolve tokenOut '${tokenOut}' on ${chainName}` };

  // Get token decimals
  const [decimalsIn, decimalsOut, symbolIn, symbolOut] = await Promise.all([
    client.readContract({ address: tokenInAddr, abi: ERC20_MINIMAL, functionName: "decimals" }),
    client.readContract({ address: tokenOutAddr, abi: ERC20_MINIMAL, functionName: "decimals" }),
    client.readContract({ address: tokenInAddr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: tokenOutAddr, abi: ERC20_MINIMAL, functionName: "symbol" }),
  ]);

  const amountInWei = parseUnits(amountIn, decimalsIn);

  let amounts: readonly bigint[];

  if (dex === "aerodrome") {
    // Aerodrome uses route structs
    const routes = [
      {
        from: tokenInAddr,
        to: tokenOutAddr,
        stable: false, // volatile pool by default
        factory: AERODROME_FACTORY,
      },
    ];

    try {
      amounts = await client.readContract({
        address: AERODROME_ROUTER,
        abi: AERODROME_ROUTER_ABI,
        functionName: "getAmountsOut",
        args: [amountInWei, routes],
      });
    } catch (e) {
      // Try stable pool if volatile fails
      try {
        const stableRoutes = [{ ...routes[0], stable: true }];
        amounts = await client.readContract({
          address: AERODROME_ROUTER,
          abi: AERODROME_ROUTER_ABI,
          functionName: "getAmountsOut",
          args: [amountInWei, stableRoutes],
        });
      } catch {
        return {
          error: `No Aerodrome pool found for ${symbolIn}/${symbolOut}. Original error: ${e instanceof Error ? e.message : String(e)}`,
        };
      }
    }
  } else {
    // Uniswap V2 uses path array
    const path = [tokenInAddr, tokenOutAddr];

    try {
      amounts = await client.readContract({
        address: UNISWAP_V2_ROUTER,
        abi: UNISWAP_V2_ROUTER_ABI,
        functionName: "getAmountsOut",
        args: [amountInWei, path],
      });
    } catch (e) {
      return {
        error: `No Uniswap V2 route for ${symbolIn}/${symbolOut}: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }

  const amountOut = amounts[amounts.length - 1];
  const amountOutFormatted = formatUnits(amountOut, decimalsOut);
  const amountInFormatted = formatUnits(amountInWei, decimalsIn);

  // Calculate effective price
  const pricePerTokenIn =
    Number(amountOutFormatted) / Number(amountInFormatted);

  return {
    dex,
    chain: chainName,
    tokenIn: {
      address: tokenInAddr,
      symbol: symbolIn,
      decimals: decimalsIn,
      amount: amountInWei.toString(),
      amountFormatted: amountInFormatted,
    },
    tokenOut: {
      address: tokenOutAddr,
      symbol: symbolOut,
      decimals: decimalsOut,
      amount: amountOut.toString(),
      amountFormatted: amountOutFormatted,
    },
    effectivePrice: pricePerTokenIn,
    route: [tokenInAddr, tokenOutAddr],
  };
}

export const swapQuoteTool: DefiToolDefinition = {
  name: "defi-swap-quote",
  description:
    "Get a swap quote from Aerodrome (Base) or Uniswap V2 (Ethereum) router. Returns expected output amount and effective price. Read-only, no transaction sent.",
  inputSchema,
  handler,
};
