import { z } from "zod";
import { formatEther, formatGwei } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

// Common swap method selectors for filtering
const SWAP_SELECTORS = new Set([
  "0x38ed1739", // swapExactTokensForTokens
  "0x8803dbee", // swapTokensForExactTokens
  "0x7ff36ab5", // swapExactETHForTokens
  "0x18cbafe5", // swapExactTokensForETH
  "0x5c11d795", // swapExactTokensForTokensSupportingFeeOnTransferTokens
  "0xfb3bdb41", // swapETHForExactTokens
  "0x04e45aaf", // exactInputSingle (V3)
  "0xb858183f", // exactInput (V3)
  "0x414bf389", // exactInputSingle (V3 Router)
  "0xc04b8d59", // exactInput (V3 Router)
  "0x472b43f3", // swapExactTokensForTokens (V3 Router02)
  "0x42712a67", // swapTokensForExactTokens (V3 Router02)
]);

// ERC-20 transfer selector
const TRANSFER_SELECTOR = "0xa9059cbb";
const TRANSFER_FROM_SELECTOR = "0x23b872dd";

const inputSchema = {
  type: "object" as const,
  properties: {
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
    filter: {
      type: "string",
      enum: ["swap", "transfer", "all"],
      description:
        "Filter pending transactions: 'swap' for DEX swaps, 'transfer' for token transfers, 'all' for everything. Defaults to 'all'.",
    },
    minValue: {
      type: "string",
      description:
        "Minimum native token value in ETH (e.g. '0.1'). Defaults to '0'.",
    },
  },
};

const schema = z.object({
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  filter: z.enum(["swap", "transfer", "all"]).default("all"),
  minValue: z.string().default("0"),
});

function classifyTransaction(input: string): "swap" | "transfer" | "other" {
  const selector = input.slice(0, 10);
  if (SWAP_SELECTORS.has(selector)) return "swap";
  if (selector === TRANSFER_SELECTOR || selector === TRANSFER_FROM_SELECTOR)
    return "transfer";
  return "other";
}

async function handler(args: Record<string, unknown>) {
  const { chain, filter, minValue } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);

  const minValueWei = BigInt(Math.round(parseFloat(minValue) * 1e18));

  // Attempt to get pending block (txpool content)
  // Most public RPCs do not expose eth_pendingTransactions or txpool_content.
  // We fall back to inspecting the latest block for recent transactions as a proxy.
  let pendingTxs: Array<{
    hash: string;
    from: string;
    to: string | null;
    value: string;
    valueFormatted: string;
    gasPrice: string;
    gasPriceGwei: string;
    type: "swap" | "transfer" | "other";
    input: string;
  }> = [];

  let source = "pending";

  try {
    // Try pending block first (works with some RPCs like Alchemy/Infura)
    const pendingBlock = await client.getBlock({
      blockTag: "pending",
      includeTransactions: true,
    });

    for (const tx of pendingBlock.transactions) {
      if (typeof tx === "string") continue;

      const txType = classifyTransaction(tx.input);
      if (filter !== "all" && txType !== filter) continue;
      if (tx.value < minValueWei) continue;

      pendingTxs.push({
        hash: tx.hash,
        from: tx.from,
        to: tx.to,
        value: tx.value.toString(),
        valueFormatted: formatEther(tx.value),
        gasPrice: (tx.gasPrice ?? 0n).toString(),
        gasPriceGwei: formatGwei(tx.gasPrice ?? 0n),
        type: txType,
        input: tx.input.slice(0, 10), // method selector only
      });
    }
  } catch {
    // Fallback: use latest block as recent activity snapshot
    source = "latest_block_fallback";

    try {
      const latestBlock = await client.getBlock({
        blockTag: "latest",
        includeTransactions: true,
      });

      for (const tx of latestBlock.transactions) {
        if (typeof tx === "string") continue;

        const txType = classifyTransaction(tx.input);
        if (filter !== "all" && txType !== filter) continue;
        if (tx.value < minValueWei) continue;

        pendingTxs.push({
          hash: tx.hash,
          from: tx.from,
          to: tx.to,
          value: tx.value.toString(),
          valueFormatted: formatEther(tx.value),
          gasPrice: (tx.gasPrice ?? 0n).toString(),
          gasPriceGwei: formatGwei(tx.gasPrice ?? 0n),
          type: txType,
          input: tx.input.slice(0, 10),
        });
      }
    } catch (e) {
      return {
        error: `Failed to fetch transactions: ${e instanceof Error ? e.message : String(e)}`,
        chain: chainName,
        note: "Most public RPCs do not expose mempool data. Use a premium RPC provider (Alchemy, Infura) for pending transaction access.",
      };
    }
  }

  // Sort by gas price descending (highest priority first)
  pendingTxs.sort(
    (a, b) => Number(BigInt(b.gasPrice) - BigInt(a.gasPrice)),
  );

  // Cap results
  const maxResults = 50;
  const truncated = pendingTxs.length > maxResults;
  if (truncated) pendingTxs = pendingTxs.slice(0, maxResults);

  return {
    chain: chainName,
    source,
    filter,
    minValue,
    transactionCount: pendingTxs.length,
    truncated,
    transactions: pendingTxs,
    note:
      source === "latest_block_fallback"
        ? "Mempool access unavailable on this RPC. Showing latest block transactions as a proxy. Use Alchemy or Infura WebSocket RPC for real pending tx monitoring."
        : "Showing pending transactions from the mempool snapshot.",
  };
}

export const mempoolWatchTool: DefiToolDefinition = {
  name: "defi-mempool-watch",
  description:
    "Monitor pending transactions (mempool snapshot). Filters by swap/transfer type and minimum value. Note: most public RPCs limit mempool access; falls back to latest block. Read-only.",
  inputSchema,
  handler,
};
