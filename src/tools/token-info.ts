import { z } from "zod";
import { type Address, erc20Abi, formatUnits, isAddress } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES, TOKENS } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const inputSchema = {
  type: "object" as const,
  properties: {
    token: {
      type: "string",
      description: "Token address (0x...) or symbol (USDC, WETH)",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
  },
  required: ["token"],
};

const schema = z.object({
  token: z.string(),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

function resolveToken(token: string, chain: ChainName): Address | null {
  if (isAddress(token)) return token;
  return TOKENS[token.toUpperCase()]?.[chain] ?? null;
}

async function handler(args: Record<string, unknown>) {
  const { token, chain } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);
  const tokenAddr = resolveToken(token, chainName);

  if (!tokenAddr) {
    return { error: `Cannot resolve token "${token}" on ${chainName}` };
  }

  const [name, symbol, decimals, totalSupply] = await Promise.all([
    client.readContract({
      address: tokenAddr,
      abi: erc20Abi,
      functionName: "name",
    }),
    client.readContract({
      address: tokenAddr,
      abi: erc20Abi,
      functionName: "symbol",
    }),
    client.readContract({
      address: tokenAddr,
      abi: erc20Abi,
      functionName: "decimals",
    }),
    client.readContract({
      address: tokenAddr,
      abi: erc20Abi,
      functionName: "totalSupply",
    }),
  ]);

  return {
    address: tokenAddr,
    name,
    symbol,
    decimals,
    totalSupply: totalSupply.toString(),
    totalSupplyFormatted: formatUnits(totalSupply, decimals),
    chain: chainName,
  };
}

export const tokenInfoTool: DefiToolDefinition = {
  name: "defi-token-info",
  description:
    "Get ERC-20 token metadata: name, symbol, decimals, total supply. Accepts token address or symbol.",
  inputSchema,
  handler,
};
