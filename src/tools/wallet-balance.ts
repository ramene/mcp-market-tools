import { z } from "zod";
import { type Address, erc20Abi, formatUnits, isAddress } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES, TOKENS } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const inputSchema = {
  type: "object" as const,
  properties: {
    address: {
      type: "string",
      description: "Wallet address to check (0x...)",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
    tokens: {
      type: "array",
      items: { type: "string" },
      description:
        "Token addresses or symbols (USDC, WETH) to check. Defaults to common tokens.",
    },
  },
  required: ["address"],
};

const schema = z.object({
  address: z.string().refine(isAddress, "Invalid address"),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  tokens: z.array(z.string()).optional(),
});

function resolveTokenAddress(
  token: string,
  chain: ChainName,
): Address | null {
  if (isAddress(token)) return token;
  const upper = token.toUpperCase();
  return TOKENS[upper]?.[chain] ?? null;
}

async function handler(args: Record<string, unknown>) {
  const { address, chain, tokens } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);
  const addr = address as Address;

  // Get native balance
  const nativeBalance = await client.getBalance({ address: addr });

  // Resolve token list
  const tokenList = tokens?.length
    ? tokens
    : ["USDC", "WETH"];

  const tokenBalances = await Promise.all(
    tokenList.map(async (token) => {
      const tokenAddr = resolveTokenAddress(token, chainName);
      if (!tokenAddr) return { token, error: `Unknown token on ${chainName}` };

      try {
        const [balance, symbol, decimals] = await Promise.all([
          client.readContract({
            address: tokenAddr,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [addr],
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
        ]);

        return {
          token: symbol,
          address: tokenAddr,
          balance: balance.toString(),
          formatted: formatUnits(balance, decimals),
          decimals,
        };
      } catch (e) {
        return {
          token,
          address: tokenAddr,
          error: `Failed to read: ${e instanceof Error ? e.message : String(e)}`,
        };
      }
    }),
  );

  return {
    address: addr,
    chain: chainName,
    nativeBalance: nativeBalance.toString(),
    nativeFormatted: formatUnits(nativeBalance, 18),
    tokens: tokenBalances,
  };
}

export const walletBalanceTool: DefiToolDefinition = {
  name: "defi-wallet-balance",
  description:
    "Check native and ERC-20 token balances for any wallet address. Supports token symbols (USDC, WETH) or contract addresses.",
  inputSchema,
  handler,
};
