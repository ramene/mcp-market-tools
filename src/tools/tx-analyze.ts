import { z } from "zod";
import { type Hash, formatEther, formatGwei, parseAbi } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

// Common swap method selectors
const SWAP_SELECTORS: Record<string, string> = {
  "0x38ed1739": "swapExactTokensForTokens",
  "0x8803dbee": "swapTokensForExactTokens",
  "0x7ff36ab5": "swapExactETHForTokens",
  "0x18cbafe5": "swapExactTokensForETH",
  "0x5c11d795": "swapExactTokensForTokensSupportingFeeOnTransferTokens",
  "0xfb3bdb41": "swapETHForExactTokens",
  "0x04e45aaf": "exactInputSingle (V3)",
  "0xb858183f": "exactInput (V3)",
  "0x414bf389": "exactInputSingle (V3 Router)",
  "0xc04b8d59": "exactInput (V3 Router)",
  "0x472b43f3": "swapExactTokensForTokens (V3 Router02)",
  "0x42712a67": "swapTokensForExactTokens (V3 Router02)",
};

// ERC-20 Transfer event signature
const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4d530e9f3c";

// Uniswap V2 Swap event signature
const SWAP_V2_TOPIC =
  "0xd78ad95fa46c994b6551d0da85fc275fe613ce37657fb8d5e3d130840159d822";

// Uniswap V3 Swap event signature
const SWAP_V3_TOPIC =
  "0xc42079f94a6350d7e6235f29174924f928cc2ac818eb64fed8004e115fbcca67";

const inputSchema = {
  type: "object" as const,
  properties: {
    txHash: {
      type: "string",
      description: "Transaction hash to analyze (0x...)",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
  },
  required: ["txHash"],
};

const schema = z.object({
  txHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/, "Invalid transaction hash"),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

async function handler(args: Record<string, unknown>) {
  const { txHash, chain } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);
  const hash = txHash as Hash;

  const [tx, receipt] = await Promise.all([
    client.getTransaction({ hash }),
    client.getTransactionReceipt({ hash }),
  ]);

  // Decode method selector
  const selector = tx.input.slice(0, 10);
  const methodName = SWAP_SELECTORS[selector] ?? null;

  // Analyze logs for patterns
  const transfers = receipt.logs.filter(
    (log) => log.topics[0] === TRANSFER_TOPIC,
  );
  const swapV2Events = receipt.logs.filter(
    (log) => log.topics[0] === SWAP_V2_TOPIC,
  );
  const swapV3Events = receipt.logs.filter(
    (log) => log.topics[0] === SWAP_V3_TOPIC,
  );
  const totalSwapEvents = swapV2Events.length + swapV3Events.length;

  // Detect patterns
  const patterns: string[] = [];

  if (methodName) {
    patterns.push(`swap_detected: ${methodName}`);
  }

  if (totalSwapEvents > 1) {
    patterns.push(
      `multi_hop_swap: ${totalSwapEvents} swap events (potential arbitrage or complex route)`,
    );
  }

  if (transfers.length > 4) {
    patterns.push(
      `high_transfer_count: ${transfers.length} ERC-20 transfers (possible sandwich or complex MEV)`,
    );
  }

  const ethValue = tx.value;
  if (ethValue > 0n) {
    patterns.push(`native_value: ${formatEther(ethValue)} ETH sent`);
  }

  // Check gas price anomalies (very high gas = potential MEV)
  const effectiveGasPrice = receipt.effectiveGasPrice;
  if (effectiveGasPrice > 100_000_000_000n) {
    // > 100 gwei
    patterns.push(
      `high_gas_price: ${formatGwei(effectiveGasPrice)} gwei (possible priority gas for MEV)`,
    );
  }

  // Detect potential sandwich if tx interacts with a pool and has high gas
  const uniquePools = new Set(
    [...swapV2Events, ...swapV3Events].map((e) => e.address.toLowerCase()),
  );

  if (uniquePools.size > 0) {
    patterns.push(
      `pools_touched: ${Array.from(uniquePools).join(", ")}`,
    );
  }

  // Summarize MEV risk
  let mevRisk = "low";
  if (totalSwapEvents > 1 && transfers.length > 4) mevRisk = "medium";
  if (effectiveGasPrice > 100_000_000_000n && totalSwapEvents > 0) mevRisk = "high";

  return {
    txHash: hash,
    chain: chainName,
    from: tx.from,
    to: tx.to,
    value: ethValue.toString(),
    valueFormatted: formatEther(ethValue),
    methodSelector: selector,
    methodName: methodName ?? "unknown",
    gasUsed: receipt.gasUsed.toString(),
    effectiveGasPrice: effectiveGasPrice.toString(),
    effectiveGasPriceGwei: formatGwei(effectiveGasPrice),
    status: receipt.status === "success" ? "success" : "reverted",
    blockNumber: receipt.blockNumber.toString(),
    analysis: {
      transferCount: transfers.length,
      swapV2Events: swapV2Events.length,
      swapV3Events: swapV3Events.length,
      poolsTouched: Array.from(uniquePools),
      patterns,
      mevRisk,
    },
  };
}

export const txAnalyzeTool: DefiToolDefinition = {
  name: "defi-tx-analyze",
  description:
    "Analyze a transaction for MEV patterns: swap detection, sandwich attack indicators, arbitrage signals, and gas anomalies. Read-only.",
  inputSchema,
  handler,
};
