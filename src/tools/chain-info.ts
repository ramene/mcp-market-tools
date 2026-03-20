import { z } from "zod";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES, CHAIN_MAP } from "../lib/chains.js";
import type { ChainName } from "../lib/types.js";
import type { DefiToolDefinition } from "../lib/types.js";

const inputSchema = {
  type: "object" as const,
  properties: {
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to query. Defaults to base-mainnet.",
    },
  },
};

const schema = z.object({
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

async function handler(args: Record<string, unknown>) {
  const { chain } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);
  const viemChain = CHAIN_MAP[chainName];

  const start = Date.now();
  const [blockNumber, gasPrice] = await Promise.all([
    client.getBlockNumber(),
    client.getGasPrice().catch(() => 0n),
  ]);
  const latency = Date.now() - start;

  let baseFee: bigint | undefined;
  try {
    const block = await client.getBlock({ blockNumber });
    baseFee = block.baseFeePerGas ?? undefined;
  } catch {
    // Some chains don't support baseFee
  }

  return {
    chain: chainName,
    chainId: viemChain.id,
    name: viemChain.name,
    blockNumber: blockNumber.toString(),
    gasPrice: `${gasPrice} wei`,
    gasPriceGwei: `${Number(gasPrice) / 1e9} gwei`,
    baseFee: baseFee ? `${baseFee} wei` : "N/A",
    nativeCurrency: viemChain.nativeCurrency,
    rpcLatencyMs: latency,
  };
}

export const chainInfoTool: DefiToolDefinition = {
  name: "defi-chain-info",
  description:
    "Get chain metadata including block number, gas price, base fee, and RPC latency. Supports BASE, Ethereum, SKALE chains.",
  inputSchema,
  handler,
};
