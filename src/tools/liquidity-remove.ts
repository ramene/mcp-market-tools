import { z } from "zod";
import {
  type Address,
  type Hash,
  isAddress,
  formatUnits,
  parseAbi,
  encodeFunctionData,
  maxUint256,
} from "viem";
import { getPublicClient, getWalletClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import { getBudgetManager } from "../lib/budget.js";
import { requireWallet, getWalletAddress } from "../lib/wallet.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const PAIR_ABI = parseAbi([
  "function token0() view returns (address)",
  "function token1() view returns (address)",
  "function getReserves() view returns (uint112, uint112, uint32)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function factory() view returns (address)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

const ERC20_MINIMAL = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

const AERODROME_ROUTER = "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43" as Address;
const AERODROME_FACTORY = "0x420DD381b31aEf6683db6B902084cB0FFECe40Da" as Address;
const UNISWAP_V2_ROUTER = "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D" as Address;

const AERODROME_ROUTER_ABI = parseAbi([
  "function removeLiquidity(address tokenA, address tokenB, bool stable, uint liquidity, uint amountAMin, uint amountBMin, address to, uint deadline) returns (uint amountA, uint amountB)",
]);

const UNISWAP_V2_ROUTER_ABI = parseAbi([
  "function removeLiquidity(address tokenA, address tokenB, uint liquidity, uint amountAMin, uint amountBMin, address to, uint deadline) returns (uint amountA, uint amountB)",
]);

const inputSchema = {
  type: "object" as const,
  properties: {
    pool: {
      type: "string",
      description: "Pool/pair contract address (0x...)",
    },
    lpAmount: {
      type: "string",
      description: "LP token amount to remove (human-readable with 18 decimals), or omit to use percentage.",
    },
    percentage: {
      type: "number",
      description: "Percentage of LP tokens to remove (1-100). Used if lpAmount not provided.",
    },
    slippage: {
      type: "number",
      description: "Max slippage tolerance in percent. Defaults to 0.5.",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to execute on. Defaults to base-mainnet.",
    },
  },
  required: ["pool"],
};

const schema = z.object({
  pool: z.string().refine(isAddress, "Invalid pool address"),
  lpAmount: z.string().optional(),
  percentage: z.number().min(1).max(100).optional(),
  slippage: z.number().min(0.01).max(50).default(0.5),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

async function handler(args: Record<string, unknown>) {
  const { pool, lpAmount, percentage, slippage, chain } = schema.parse(args);
  const chainName = chain as ChainName;

  if (!lpAmount && !percentage) {
    return { error: "Provide either lpAmount or percentage to specify how much liquidity to remove." };
  }

  const wallet = requireWallet();
  const walletAddress = getWalletAddress()!;
  const client = getPublicClient(chainName);
  const walletClient = getWalletClient(chainName);

  if (!walletClient) {
    return { error: "Wallet client not configured. Set DEFI_PRIVATE_KEY." };
  }

  const poolAddr = pool as Address;

  // Read pool state
  const [token0Addr, token1Addr, reserves, totalSupply, lpBalance] = await Promise.all([
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token0" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token1" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "getReserves" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "totalSupply" }),
    client.readContract({
      address: poolAddr,
      abi: PAIR_ABI,
      functionName: "balanceOf",
      args: [walletAddress],
    }),
  ]);

  if (lpBalance === 0n) {
    return { error: "No LP tokens found in wallet for this pool." };
  }

  // Calculate LP amount to remove
  let liquidity: bigint;
  if (lpAmount) {
    liquidity = BigInt(Math.round(parseFloat(lpAmount) * 1e18));
  } else {
    liquidity = (lpBalance * BigInt(percentage!)) / 100n;
  }

  if (liquidity > lpBalance) {
    return {
      error: `Insufficient LP balance. Have: ${formatUnits(lpBalance, 18)}, requested: ${formatUnits(liquidity, 18)}`,
    };
  }

  // Read token metadata
  const [symbol0, decimals0, symbol1, decimals1] = await Promise.all([
    client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: token0Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
    client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "symbol" }),
    client.readContract({ address: token1Addr, abi: ERC20_MINIMAL, functionName: "decimals" }),
  ]);

  const [reserve0, reserve1] = [reserves[0], reserves[1]];

  // Calculate expected output amounts proportional to LP share
  const expectedAmount0 = (reserve0 * liquidity) / totalSupply;
  const expectedAmount1 = (reserve1 * liquidity) / totalSupply;

  // Budget check for gas costs (removals are low-cost, estimate conservatively)
  const gasUsdEstimate = BigInt(500_000); // ~$0.50 gas estimate
  const budget = getBudgetManager();
  const budgetCheck = budget.check(gasUsdEstimate, chainName);

  if (!budgetCheck.allowed) {
    return {
      error: `Budget check failed: ${budgetCheck.reason}`,
      remainingSession: budgetCheck.remainingSession.toString(),
      remainingDay: budgetCheck.remainingDay.toString(),
    };
  }

  // Detect DEX
  let isAerodrome = false;
  try {
    const factory = await client.readContract({
      address: poolAddr,
      abi: PAIR_ABI,
      functionName: "factory",
    });
    isAerodrome = factory.toLowerCase() === AERODROME_FACTORY.toLowerCase();
  } catch {
    isAerodrome = chainName === "base-mainnet";
  }

  const routerAddr = isAerodrome ? AERODROME_ROUTER : UNISWAP_V2_ROUTER;

  // Approve LP tokens to router if needed
  const currentAllowance = await client.readContract({
    address: poolAddr,
    abi: PAIR_ABI,
    functionName: "allowance",
    args: [walletAddress, routerAddr],
  });

  let approvalTx: Hash | null = null;
  if (currentAllowance < liquidity) {
    const approveData = encodeFunctionData({
      abi: PAIR_ABI,
      functionName: "approve",
      args: [routerAddr, maxUint256],
    });

    approvalTx = await walletClient.sendTransaction({
      to: poolAddr,
      data: approveData,
      chain: undefined,
      account: wallet,
    });
    await client.waitForTransactionReceipt({ hash: approvalTx });
  }

  // Calculate min amounts with slippage
  const slippageBps = BigInt(Math.round(slippage * 100));
  const amount0Min = expectedAmount0 - (expectedAmount0 * slippageBps) / 10000n;
  const amount1Min = expectedAmount1 - (expectedAmount1 * slippageBps) / 10000n;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);

  // Execute removeLiquidity
  let txHash: Hash;

  if (isAerodrome) {
    const data = encodeFunctionData({
      abi: AERODROME_ROUTER_ABI,
      functionName: "removeLiquidity",
      args: [
        token0Addr,
        token1Addr,
        false, // volatile
        liquidity,
        amount0Min,
        amount1Min,
        walletAddress,
        deadline,
      ],
    });

    txHash = await walletClient.sendTransaction({
      to: AERODROME_ROUTER,
      data,
      chain: undefined,
      account: wallet,
    });
  } else {
    const data = encodeFunctionData({
      abi: UNISWAP_V2_ROUTER_ABI,
      functionName: "removeLiquidity",
      args: [
        token0Addr,
        token1Addr,
        liquidity,
        amount0Min,
        amount1Min,
        walletAddress,
        deadline,
      ],
    });

    txHash = await walletClient.sendTransaction({
      to: UNISWAP_V2_ROUTER,
      data,
      chain: undefined,
      account: wallet,
    });
  }

  const receipt = await client.waitForTransactionReceipt({ hash: txHash });

  // Record budget spend (gas cost)
  budget.record({
    hash: txHash,
    chain: chainName,
    amount: gasUsdEstimate,
    timestamp: Date.now(),
    description: `Remove liquidity: ${formatUnits(liquidity, 18)} LP from ${symbol0}/${symbol1}`,
  });

  return {
    success: true,
    txHash,
    dex: isAerodrome ? "Aerodrome" : "Uniswap V2",
    chain: chainName,
    pool: poolAddr,
    lpRemoved: formatUnits(liquidity, 18),
    lpRemaining: formatUnits(lpBalance - liquidity, 18),
    expectedOutput: {
      token0: {
        address: token0Addr,
        symbol: symbol0,
        amount: formatUnits(expectedAmount0, decimals0),
        minAmount: formatUnits(amount0Min, decimals0),
      },
      token1: {
        address: token1Addr,
        symbol: symbol1,
        amount: formatUnits(expectedAmount1, decimals1),
        minAmount: formatUnits(amount1Min, decimals1),
      },
    },
    slippage: `${slippage}%`,
    approvalTx,
    gasUsed: receipt.gasUsed.toString(),
    blockNumber: receipt.blockNumber.toString(),
    status: receipt.status,
  };
}

export const liquidityRemoveTool: DefiToolDefinition = {
  name: "defi-liquidity-remove",
  description:
    "Remove liquidity from an AMM pool via router. Supports absolute LP amount or percentage. Budget-gated for gas costs. Handles LP token approval automatically.",
  inputSchema,
  handler,
};
