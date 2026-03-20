import { z } from "zod";
import {
  type Address,
  type Hash,
  isAddress,
  formatUnits,
  parseAbi,
  parseUnits,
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
  "function factory() view returns (address)",
]);

const ERC20_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

const AERODROME_ROUTER = "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43" as Address;
const AERODROME_FACTORY = "0x420DD381b31aEf6683db6B902084cB0FFECe40Da" as Address;
const UNISWAP_V2_ROUTER = "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D" as Address;

const AERODROME_ROUTER_ABI = parseAbi([
  "function addLiquidity(address tokenA, address tokenB, bool stable, uint amountADesired, uint amountBDesired, uint amountAMin, uint amountBMin, address to, uint deadline) returns (uint amountA, uint amountB, uint liquidity)",
]);

const UNISWAP_V2_ROUTER_ABI = parseAbi([
  "function addLiquidity(address tokenA, address tokenB, uint amountADesired, uint amountBDesired, uint amountAMin, uint amountBMin, address to, uint deadline) returns (uint amountA, uint amountB, uint liquidity)",
]);

const inputSchema = {
  type: "object" as const,
  properties: {
    pool: {
      type: "string",
      description: "Pool/pair contract address (0x...)",
    },
    amount0: {
      type: "string",
      description: "Amount of token0 to add (human-readable, e.g. '100.0')",
    },
    amount1: {
      type: "string",
      description: "Amount of token1 to add (human-readable, e.g. '0.05')",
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
  required: ["pool", "amount0", "amount1"],
};

const schema = z.object({
  pool: z.string().refine(isAddress, "Invalid pool address"),
  amount0: z.string(),
  amount1: z.string(),
  slippage: z.number().min(0.01).max(50).default(0.5),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
});

async function handler(args: Record<string, unknown>) {
  const { pool, amount0, amount1, slippage, chain } = schema.parse(args);
  const chainName = chain as ChainName;

  const wallet = requireWallet();
  const walletAddress = getWalletAddress()!;
  const client = getPublicClient(chainName);
  const walletClient = getWalletClient(chainName);

  if (!walletClient) {
    return { error: "Wallet client not configured. Set DEFI_PRIVATE_KEY." };
  }

  const poolAddr = pool as Address;

  // Read pool tokens
  const [token0Addr, token1Addr] = await Promise.all([
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token0" }),
    client.readContract({ address: poolAddr, abi: PAIR_ABI, functionName: "token1" }),
  ]);

  // Read token metadata
  const [symbol0, decimals0, symbol1, decimals1] = await Promise.all([
    client.readContract({ address: token0Addr, abi: ERC20_ABI, functionName: "symbol" }),
    client.readContract({ address: token0Addr, abi: ERC20_ABI, functionName: "decimals" }),
    client.readContract({ address: token1Addr, abi: ERC20_ABI, functionName: "symbol" }),
    client.readContract({ address: token1Addr, abi: ERC20_ABI, functionName: "decimals" }),
  ]);

  const amount0Wei = parseUnits(amount0, decimals0);
  const amount1Wei = parseUnits(amount1, decimals1);

  // Budget check - estimate combined USD value
  const usdEstimate = BigInt(
    Math.round((parseFloat(amount0) + parseFloat(amount1)) * 1_000_000),
  );
  const budget = getBudgetManager();
  const budgetCheck = budget.check(usdEstimate, chainName);

  if (!budgetCheck.allowed) {
    return {
      error: `Budget check failed: ${budgetCheck.reason}`,
      remainingSession: budgetCheck.remainingSession.toString(),
      remainingDay: budgetCheck.remainingDay.toString(),
    };
  }

  if (budgetCheck.requiresApproval) {
    return {
      error: "Transaction requires manual approval (exceeds auto-approval threshold)",
      requiresApproval: true,
    };
  }

  // Detect DEX by checking factory
  let isAerodrome = false;
  try {
    const factory = await client.readContract({
      address: poolAddr,
      abi: PAIR_ABI,
      functionName: "factory",
    });
    isAerodrome = factory.toLowerCase() === AERODROME_FACTORY.toLowerCase();
  } catch {
    // Default to Aerodrome on Base, Uniswap on Ethereum
    isAerodrome = chainName === "base-mainnet";
  }

  const routerAddr = isAerodrome ? AERODROME_ROUTER : UNISWAP_V2_ROUTER;

  // Approve tokens if needed
  const [allowance0, allowance1] = await Promise.all([
    client.readContract({
      address: token0Addr,
      abi: ERC20_ABI,
      functionName: "allowance",
      args: [walletAddress, routerAddr],
    }),
    client.readContract({
      address: token1Addr,
      abi: ERC20_ABI,
      functionName: "allowance",
      args: [walletAddress, routerAddr],
    }),
  ]);

  const approvalTxs: Hash[] = [];

  if (allowance0 < amount0Wei) {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "approve",
      args: [routerAddr, maxUint256],
    });
    const hash = await walletClient.sendTransaction({
      to: token0Addr,
      data,
      chain: undefined,
      account: wallet,
    });
    approvalTxs.push(hash);
    await client.waitForTransactionReceipt({ hash });
  }

  if (allowance1 < amount1Wei) {
    const data = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "approve",
      args: [routerAddr, maxUint256],
    });
    const hash = await walletClient.sendTransaction({
      to: token1Addr,
      data,
      chain: undefined,
      account: wallet,
    });
    approvalTxs.push(hash);
    await client.waitForTransactionReceipt({ hash });
  }

  // Calculate min amounts with slippage
  const slippageBps = BigInt(Math.round(slippage * 100));
  const amount0Min = amount0Wei - (amount0Wei * slippageBps) / 10000n;
  const amount1Min = amount1Wei - (amount1Wei * slippageBps) / 10000n;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200);

  // Execute addLiquidity
  let txHash: Hash;

  if (isAerodrome) {
    const data = encodeFunctionData({
      abi: AERODROME_ROUTER_ABI,
      functionName: "addLiquidity",
      args: [
        token0Addr,
        token1Addr,
        false, // volatile pool
        amount0Wei,
        amount1Wei,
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
      functionName: "addLiquidity",
      args: [
        token0Addr,
        token1Addr,
        amount0Wei,
        amount1Wei,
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

  // Record budget spend
  budget.record({
    hash: txHash,
    chain: chainName,
    amount: usdEstimate,
    timestamp: Date.now(),
    description: `Add liquidity: ${amount0} ${symbol0} + ${amount1} ${symbol1}`,
  });

  return {
    success: true,
    txHash,
    dex: isAerodrome ? "Aerodrome" : "Uniswap V2",
    chain: chainName,
    pool: poolAddr,
    token0: {
      address: token0Addr,
      symbol: symbol0,
      amountDesired: amount0,
      amountMin: formatUnits(amount0Min, decimals0),
    },
    token1: {
      address: token1Addr,
      symbol: symbol1,
      amountDesired: amount1,
      amountMin: formatUnits(amount1Min, decimals1),
    },
    slippage: `${slippage}%`,
    approvalTxs,
    gasUsed: receipt.gasUsed.toString(),
    blockNumber: receipt.blockNumber.toString(),
    status: receipt.status,
  };
}

export const liquidityAddTool: DefiToolDefinition = {
  name: "defi-liquidity-add",
  description:
    "Add liquidity to an AMM pool via router (Aerodrome on Base, Uniswap V2 on Ethereum). Budget-gated. Handles token approvals automatically.",
  inputSchema,
  handler,
};
