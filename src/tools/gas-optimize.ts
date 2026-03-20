import { z } from "zod";
import { formatGwei } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const inputSchema = {
  type: "object" as const,
  properties: {
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
    urgency: {
      type: "string",
      enum: ["low", "medium", "high"],
      description:
        "Transaction urgency: 'low' (next few minutes), 'medium' (next minute), 'high' (next block). Defaults to 'medium'.",
    },
  },
};

const schema = z.object({
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  urgency: z.enum(["low", "medium", "high"]).default("medium"),
});

// Urgency multipliers for maxPriorityFeePerGas
const URGENCY_MULTIPLIER: Record<string, number> = {
  low: 0.8,
  medium: 1.0,
  high: 1.5,
};

// Common gas amounts for cost estimation
const GAS_ESTIMATES: Record<string, number> = {
  transfer: 21000,
  erc20Transfer: 65000,
  swapV2: 150000,
  swapV3: 185000,
  uniswapMultihop: 300000,
  contractDeploy: 500000,
};

async function handler(args: Record<string, unknown>) {
  const { chain, urgency } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);

  // Fetch current gas data
  const [gasPrice, block, feeHistory] = await Promise.all([
    client.getGasPrice(),
    client.getBlock({ blockTag: "latest" }),
    client
      .getFeeHistory({
        blockCount: 5,
        rewardPercentiles: [10, 25, 50, 75, 90],
      })
      .catch(() => null),
  ]);

  const baseFee = block.baseFeePerGas ?? 0n;
  const blockUtilization = block.gasUsed
    ? Number((block.gasUsed * 100n) / (block.gasLimit || 1n))
    : 0;

  // Calculate priority fee recommendations from fee history
  let priorityFeeLow = 0n;
  let priorityFeeMedium = 0n;
  let priorityFeeHigh = 0n;

  if (feeHistory?.reward && feeHistory.reward.length > 0) {
    // Average the percentiles across recent blocks
    const rewardArrays = feeHistory.reward;
    const len = BigInt(rewardArrays.length);

    const sum = (idx: number) =>
      rewardArrays.reduce((acc, r) => acc + (r[idx] ?? 0n), 0n);

    priorityFeeLow = sum(0) / len; // 10th percentile
    priorityFeeMedium = sum(2) / len; // 50th percentile
    priorityFeeHigh = sum(4) / len; // 90th percentile
  } else {
    // Fallback: derive from gasPrice and baseFee
    const priorityEstimate = gasPrice > baseFee ? gasPrice - baseFee : 1000000000n; // 1 gwei fallback
    priorityFeeLow = (priorityEstimate * 80n) / 100n;
    priorityFeeMedium = priorityEstimate;
    priorityFeeHigh = (priorityEstimate * 150n) / 100n;
  }

  // Select recommended fees based on urgency
  const multiplier = URGENCY_MULTIPLIER[urgency];
  const selectedPriority =
    urgency === "low"
      ? priorityFeeLow
      : urgency === "high"
        ? priorityFeeHigh
        : priorityFeeMedium;

  // maxFeePerGas = 2 * baseFee + maxPriorityFeePerGas (EIP-1559 recommendation)
  const recommendedMaxFee = baseFee * 2n + selectedPriority;

  // Base fee trend from fee history
  let baseFeeTrend = "stable";
  if (feeHistory?.baseFeePerGas && feeHistory.baseFeePerGas.length >= 2) {
    const fees = feeHistory.baseFeePerGas;
    const oldest = fees[0];
    const newest = fees[fees.length - 1];
    if (newest > oldest + oldest / 10n) baseFeeTrend = "rising";
    else if (newest < oldest - oldest / 10n) baseFeeTrend = "falling";
  }

  // Cost estimates for common operations
  const costEstimates = Object.fromEntries(
    Object.entries(GAS_ESTIMATES).map(([op, gasUnits]) => {
      const costWei = BigInt(gasUnits) * recommendedMaxFee;
      const costGwei = Number(costWei) / 1e9;
      const costEth = Number(costWei) / 1e18;
      return [
        op,
        {
          gasUnits,
          estimatedCostWei: costWei.toString(),
          estimatedCostGwei: costGwei.toFixed(2),
          estimatedCostEth: costEth.toFixed(6),
        },
      ];
    }),
  );

  return {
    chain: chainName,
    urgency,
    currentBlock: {
      number: block.number?.toString(),
      baseFee: baseFee.toString(),
      baseFeeGwei: formatGwei(baseFee),
      gasUsed: block.gasUsed?.toString(),
      gasLimit: block.gasLimit?.toString(),
      utilization: `${blockUtilization}%`,
    },
    gasPrice: {
      current: gasPrice.toString(),
      currentGwei: formatGwei(gasPrice),
    },
    recommendation: {
      maxFeePerGas: recommendedMaxFee.toString(),
      maxFeePerGasGwei: formatGwei(recommendedMaxFee),
      maxPriorityFeePerGas: selectedPriority.toString(),
      maxPriorityFeePerGasGwei: formatGwei(selectedPriority),
      type: "EIP-1559",
      urgency,
    },
    priorityFees: {
      low: formatGwei(priorityFeeLow),
      medium: formatGwei(priorityFeeMedium),
      high: formatGwei(priorityFeeHigh),
    },
    baseFeeTrend,
    costEstimates,
    tips: [
      blockUtilization > 90
        ? "Block utilization is high. Consider waiting for lower congestion or use high urgency."
        : "Block utilization is moderate. Medium urgency should confirm quickly.",
      baseFeeTrend === "rising"
        ? "Base fee is trending up. Submit soon or wait for the trend to reverse."
        : baseFeeTrend === "falling"
          ? "Base fee is trending down. Waiting may save gas costs."
          : "Base fee is stable. Current recommendations are reliable.",
    ],
  };
}

export const gasOptimizeTool: DefiToolDefinition = {
  name: "defi-gas-optimize",
  description:
    "Get gas price optimization suggestions with EIP-1559 fee recommendations, cost estimates for common operations, and base fee trend analysis. Read-only.",
  inputSchema,
  handler,
};
