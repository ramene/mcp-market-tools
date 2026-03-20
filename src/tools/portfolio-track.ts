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
      description: "Wallet address to track (0x...)",
    },
    chains: {
      type: "array",
      items: {
        type: "string",
        enum: CHAIN_NAMES,
      },
      description:
        'Array of chain names to check. Defaults to ["base-mainnet", "ethereum"].',
    },
  },
  required: ["address"],
};

const schema = z.object({
  address: z.string().refine(isAddress, "Invalid address"),
  chains: z
    .array(z.enum(CHAIN_NAMES as [string, ...string[]]))
    .default(["base-mainnet", "ethereum"]),
});

// Common tokens to check on each chain
const COMMON_TOKENS = ["USDC", "WETH"];

interface ChainPortfolio {
  chain: ChainName;
  nativeBalance: string;
  nativeFormatted: string;
  nativeSymbol: string;
  tokens: Array<{
    symbol: string;
    address: string;
    balance: string;
    formatted: string;
    decimals: number;
  }>;
  error?: string;
}

async function handler(args: Record<string, unknown>) {
  const { address, chains } = schema.parse(args);
  const addr = address as Address;

  // Fetch balances across all chains in parallel
  const portfolios: ChainPortfolio[] = await Promise.all(
    chains.map(async (chainStr) => {
      const chainName = chainStr as ChainName;
      try {
        const client = getPublicClient(chainName);

        // Get native balance
        const nativeBalance = await client.getBalance({ address: addr });

        // Determine native symbol from chain
        const nativeSymbol =
          chainName === "skale-bite" || chainName === "skale-base"
            ? "sFUEL"
            : "ETH";

        // Check common tokens
        const tokenResults = await Promise.all(
          COMMON_TOKENS.map(async (tokenSymbol) => {
            const tokenAddr = TOKENS[tokenSymbol]?.[chainName];
            if (!tokenAddr) return null;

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
                symbol: symbol as string,
                address: tokenAddr,
                balance: balance.toString(),
                formatted: formatUnits(balance as bigint, decimals as number),
                decimals: decimals as number,
              };
            } catch {
              return null;
            }
          }),
        );

        return {
          chain: chainName,
          nativeBalance: nativeBalance.toString(),
          nativeFormatted: formatUnits(nativeBalance, 18),
          nativeSymbol,
          tokens: tokenResults.filter(
            (t): t is NonNullable<typeof t> => t !== null,
          ),
        };
      } catch (e) {
        return {
          chain: chainName,
          nativeBalance: "0",
          nativeFormatted: "0",
          nativeSymbol: "ETH",
          tokens: [],
          error: e instanceof Error ? e.message : String(e),
        };
      }
    }),
  );

  // Build summary
  const totalTokenBalances: Record<string, number> = {};
  let totalNativeEth = 0;

  for (const portfolio of portfolios) {
    if (portfolio.error) continue;

    if (
      portfolio.nativeSymbol === "ETH" &&
      parseFloat(portfolio.nativeFormatted) > 0
    ) {
      totalNativeEth += parseFloat(portfolio.nativeFormatted);
    }

    for (const token of portfolio.tokens) {
      const formatted = parseFloat(token.formatted);
      if (formatted > 0) {
        totalTokenBalances[token.symbol] =
          (totalTokenBalances[token.symbol] ?? 0) + formatted;
      }
    }
  }

  return {
    address: addr,
    chainsQueried: chains,
    portfolios,
    summary: {
      totalNativeETH: totalNativeEth.toFixed(6),
      tokenTotals: Object.fromEntries(
        Object.entries(totalTokenBalances).map(([sym, val]) => [
          sym,
          val.toFixed(6),
        ]),
      ),
    },
    note: "Token prices are not included. Balances are raw on-chain values. Use a price oracle for USD valuations.",
  };
}

export const portfolioTrackTool: DefiToolDefinition = {
  name: "defi-portfolio-track",
  description:
    "Track portfolio balances across multiple chains. Returns native and common ERC-20 token balances for a wallet address on all specified chains. Read-only.",
  inputSchema,
  handler,
};
