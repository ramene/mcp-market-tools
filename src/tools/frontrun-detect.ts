import { z } from "zod";
import { type Hash, formatEther } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition, MevPattern } from "../lib/types.js";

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
      description:
        "Single transaction hash to check for sandwich attacks around it. Optional if blockStart is provided.",
    },
    blockStart: {
      type: "number",
      description: "Start block number for range scan. Required if txHash is not provided.",
    },
    blockEnd: {
      type: "number",
      description:
        "End block number for range scan. Defaults to blockStart (single block). Max range: 5 blocks.",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
  },
};

const schema = z
  .object({
    txHash: z.string().regex(/^0x[a-fA-F0-9]{64}$/).optional(),
    blockStart: z.number().int().positive().optional(),
    blockEnd: z.number().int().positive().optional(),
    chain: z
      .enum(CHAIN_NAMES as [string, ...string[]])
      .default("base-mainnet"),
  })
  .refine((d) => d.txHash || d.blockStart, {
    message: "Provide either txHash or blockStart",
  });

interface SwapTx {
  hash: Hash;
  from: string;
  to: string | null;
  pool: string;
  blockNumber: bigint;
  transactionIndex: number;
  gasPrice: bigint;
}

async function handler(args: Record<string, unknown>) {
  const parsed = schema.parse(args);
  const chainName = parsed.chain as ChainName;
  const client = getPublicClient(chainName);

  // Determine block range to scan
  let startBlock: bigint;
  let endBlock: bigint;

  if (parsed.txHash) {
    const receipt = await client.getTransactionReceipt({
      hash: parsed.txHash as Hash,
    });
    startBlock = receipt.blockNumber;
    endBlock = receipt.blockNumber;
  } else {
    startBlock = BigInt(parsed.blockStart!);
    endBlock = parsed.blockEnd ? BigInt(parsed.blockEnd) : startBlock;
  }

  // Cap range at 5 blocks to avoid excessive RPC calls
  if (endBlock - startBlock > 5n) {
    endBlock = startBlock + 5n;
  }

  // Collect all swap events in the block range
  const swapTxs: SwapTx[] = [];

  for (let blockNum = startBlock; blockNum <= endBlock; blockNum++) {
    const block = await client.getBlock({
      blockNumber: blockNum,
      includeTransactions: true,
    });

    for (const tx of block.transactions) {
      if (typeof tx === "string") continue; // skip if just hash

      // Get receipt to check for swap events
      let receipt;
      try {
        receipt = await client.getTransactionReceipt({ hash: tx.hash });
      } catch {
        continue;
      }

      const swapLogs = receipt.logs.filter(
        (log) =>
          log.topics[0] === SWAP_V2_TOPIC || log.topics[0] === SWAP_V3_TOPIC,
      );

      for (const log of swapLogs) {
        swapTxs.push({
          hash: tx.hash,
          from: tx.from,
          to: tx.to,
          pool: log.address.toLowerCase(),
          blockNumber: blockNum,
          transactionIndex: receipt.transactionIndex,
          gasPrice: tx.gasPrice ?? 0n,
        });
      }
    }
  }

  // Detect sandwich patterns:
  // Same pool touched by different senders where:
  //   tx_A (attacker) -> tx_V (victim) -> tx_B (attacker) in adjacent indices
  const patterns: MevPattern[] = [];
  const poolGroups = new Map<string, SwapTx[]>();

  for (const swap of swapTxs) {
    const group = poolGroups.get(swap.pool) ?? [];
    group.push(swap);
    poolGroups.set(swap.pool, group);
  }

  for (const [pool, swaps] of poolGroups.entries()) {
    if (swaps.length < 3) continue;

    // Sort by block and tx index
    swaps.sort((a, b) => {
      if (a.blockNumber !== b.blockNumber)
        return Number(a.blockNumber - b.blockNumber);
      return a.transactionIndex - b.transactionIndex;
    });

    // Sliding window of 3
    for (let i = 0; i <= swaps.length - 3; i++) {
      const a = swaps[i];
      const v = swaps[i + 1];
      const b = swaps[i + 2];

      // Sandwich: same sender for a and b, different sender for v
      if (
        a.from.toLowerCase() === b.from.toLowerCase() &&
        a.from.toLowerCase() !== v.from.toLowerCase() &&
        a.blockNumber === v.blockNumber &&
        v.blockNumber === b.blockNumber
      ) {
        // Check adjacency
        if (
          v.transactionIndex === a.transactionIndex + 1 &&
          b.transactionIndex === v.transactionIndex + 1
        ) {
          patterns.push({
            type: "sandwich",
            confidence: 0.9,
            transactions: [a.hash, v.hash, b.hash],
            details: `Sandwich on pool ${pool}: attacker ${a.from} wraps victim ${v.from} (tx indices ${a.transactionIndex}-${v.transactionIndex}-${b.transactionIndex})`,
          });
        } else if (
          b.transactionIndex > v.transactionIndex &&
          v.transactionIndex > a.transactionIndex
        ) {
          patterns.push({
            type: "sandwich",
            confidence: 0.6,
            transactions: [a.hash, v.hash, b.hash],
            details: `Possible sandwich on pool ${pool}: same attacker ${a.from} before and after ${v.from}, non-adjacent`,
          });
        }
      }

      // Frontrun: different senders, first one has higher gas
      if (
        a.from.toLowerCase() !== v.from.toLowerCase() &&
        a.gasPrice > v.gasPrice &&
        a.transactionIndex === v.transactionIndex - 1
      ) {
        patterns.push({
          type: "frontrun",
          confidence: 0.5,
          transactions: [a.hash, v.hash],
          details: `Potential frontrun on pool ${pool}: ${a.from} (gas ${formatEther(a.gasPrice)} ETH) placed before ${v.from} (gas ${formatEther(v.gasPrice)} ETH)`,
        });
      }
    }
  }

  // If single tx mode, highlight findings about that tx
  let targetTxAnalysis = null;
  if (parsed.txHash) {
    const targetHash = parsed.txHash.toLowerCase();
    const relatedPatterns = patterns.filter((p) =>
      p.transactions.some((t) => t.toLowerCase() === targetHash),
    );
    targetTxAnalysis = {
      txHash: parsed.txHash,
      involvedInPatterns: relatedPatterns.length,
      patterns: relatedPatterns,
    };
  }

  return {
    chain: chainName,
    blockRange: {
      start: startBlock.toString(),
      end: endBlock.toString(),
    },
    totalSwapTransactions: swapTxs.length,
    uniquePools: poolGroups.size,
    patternsDetected: patterns.length,
    patterns,
    targetTxAnalysis,
    note: "Detection uses heuristics on swap event ordering and sender patterns. High-confidence results (>0.8) are strong indicators.",
  };
}

export const frontrunDetectTool: DefiToolDefinition = {
  name: "defi-frontrun-detect",
  description:
    "Detect frontrunning and sandwich attacks in a block range or around a specific transaction. Analyzes swap event ordering and sender patterns. Read-only.",
  inputSchema,
  handler,
};
