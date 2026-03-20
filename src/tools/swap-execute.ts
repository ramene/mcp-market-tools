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
import { CHAIN_NAMES, TOKENS } from "../lib/chains.js";
import { getBudgetManager } from "../lib/budget.js";
import { requireWallet, getWalletAddress } from "../lib/wallet.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const AERODROME_ROUTER = "0xcF77a3Ba9A5CA399B7c97c74d54e5b1Beb874E43" as Address;
const AERODROME_FACTORY = "0x420DD381b31aEf6683db6B902084cB0FFECe40Da" as Address;
const UNISWAP_V2_ROUTER = "0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D" as Address;

const ERC20_ABI = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

const AERODROME_ROUTER_ABI = parseAbi([
  "function swapExactTokensForTokens(uint amountIn, uint amountOutMin, (address from, address to, bool stable, address factory)[] calldata routes, address to, uint deadline) returns (uint[] memory amounts)",
  "function getAmountsOut(uint amountIn, (address from, address to, bool stable, address factory)[] calldata routes) view returns (uint[] memory amounts)",
]);

const UNISWAP_V2_ROUTER_ABI = parseAbi([
  "function swapExactTokensForTokens(uint amountIn, uint amountOutMin, address[] calldata path, address to, uint deadline) returns (uint[] memory amounts)",
  "function getAmountsOut(uint amountIn, address[] calldata path) view returns (uint[] memory amounts)",
]);

const inputSchema = {
  type: "object" as const,
  properties: {
    tokenIn: {
      type: "string",
      description: "Input token address (0x...) or symbol (USDC, WETH)",
    },
    tokenOut: {
      type: "string",
      description: "Output token address (0x...) or symbol (USDC, WETH)",
    },
    amountIn: {
      type: "string",
      description: "Amount of input token (human-readable, e.g. '1.0')",
    },
    slippage: {
      type: "number",
      description: "Max slippage tolerance in percent (e.g. 0.5 for 0.5%). Defaults to 0.5.",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to execute on. Defaults to base-mainnet.",
    },
    dex: {
      type: "string",
      enum: ["aerodrome", "uniswap"],
      description: "DEX to use. Defaults to aerodrome.",
    },
  },
  required: ["tokenIn", "tokenOut", "amountIn"],
};

const schema = z.object({
  tokenIn: z.string(),
  tokenOut: z.string(),
  amountIn: z.string(),
  slippage: z.number().min(0.01).max(50).default(0.5),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("base-mainnet"),
  dex: z.enum(["aerodrome", "uniswap"]).default("aerodrome"),
});

function resolveToken(token: string, chain: ChainName): Address | null {
  if (isAddress(token)) return token;
  const upper = token.toUpperCase();
  return TOKENS[upper]?.[chain] ?? null;
}

async function handler(args: Record<string, unknown>) {
  const { tokenIn, tokenOut, amountIn, slippage, chain, dex } = schema.parse(args);
  const chainName = chain as ChainName;

  // Require wallet for signing
  const wallet = requireWallet();
  const walletAddress = getWalletAddress()!;
  const client = getPublicClient(chainName);
  const walletClient = getWalletClient(chainName);

  if (!walletClient) {
    return { error: "Wallet client not configured. Set DEFI_PRIVATE_KEY." };
  }

  const tokenInAddr = resolveToken(tokenIn, chainName);
  const tokenOutAddr = resolveToken(tokenOut, chainName);

  if (!tokenInAddr) return { error: `Cannot resolve tokenIn '${tokenIn}' on ${chainName}` };
  if (!tokenOutAddr) return { error: `Cannot resolve tokenOut '${tokenOut}' on ${chainName}` };

  // Get token metadata
  const [decimalsIn, decimalsOut, symbolIn, symbolOut] = await Promise.all([
    client.readContract({ address: tokenInAddr, abi: ERC20_ABI, functionName: "decimals" }),
    client.readContract({ address: tokenOutAddr, abi: ERC20_ABI, functionName: "decimals" }),
    client.readContract({ address: tokenInAddr, abi: ERC20_ABI, functionName: "symbol" }),
    client.readContract({ address: tokenOutAddr, abi: ERC20_ABI, functionName: "symbol" }),
  ]);

  const amountInWei = parseUnits(amountIn, decimalsIn);

  // Budget check - estimate USD value (simplified: use amountIn as USD proxy for stablecoins)
  // For non-stables this is approximate; a real implementation would use a price oracle
  const usdEstimate = BigInt(Math.round(parseFloat(amountIn) * 1_000_000));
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
      amount: amountIn,
      symbol: symbolIn,
    };
  }

  // Get quote for minAmountOut
  const routerAddr = dex === "aerodrome" ? AERODROME_ROUTER : UNISWAP_V2_ROUTER;
  let expectedOut: bigint;

  if (dex === "aerodrome") {
    const routes = [
      { from: tokenInAddr, to: tokenOutAddr, stable: false, factory: AERODROME_FACTORY },
    ];
    const amounts = await client.readContract({
      address: AERODROME_ROUTER,
      abi: AERODROME_ROUTER_ABI,
      functionName: "getAmountsOut",
      args: [amountInWei, routes],
    });
    expectedOut = amounts[amounts.length - 1];
  } else {
    const path = [tokenInAddr, tokenOutAddr];
    const amounts = await client.readContract({
      address: UNISWAP_V2_ROUTER,
      abi: UNISWAP_V2_ROUTER_ABI,
      functionName: "getAmountsOut",
      args: [amountInWei, path],
    });
    expectedOut = amounts[amounts.length - 1];
  }

  // Calculate minAmountOut with slippage
  const slippageBps = BigInt(Math.round(slippage * 100));
  const amountOutMin = expectedOut - (expectedOut * slippageBps) / 10000n;

  // Check and set approval if needed
  const currentAllowance = await client.readContract({
    address: tokenInAddr,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [walletAddress, routerAddr],
  });

  if (currentAllowance < amountInWei) {
    const approveData = encodeFunctionData({
      abi: ERC20_ABI,
      functionName: "approve",
      args: [routerAddr, maxUint256],
    });

    const approveHash = await walletClient.sendTransaction({
      to: tokenInAddr,
      data: approveData,
      chain: undefined,
      account: wallet,
    });

    await client.waitForTransactionReceipt({ hash: approveHash });
  }

  // Execute swap
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200); // 20 minutes
  let txHash: Hash;

  if (dex === "aerodrome") {
    const routes = [
      { from: tokenInAddr, to: tokenOutAddr, stable: false, factory: AERODROME_FACTORY },
    ];
    const swapData = encodeFunctionData({
      abi: AERODROME_ROUTER_ABI,
      functionName: "swapExactTokensForTokens",
      args: [amountInWei, amountOutMin, routes, walletAddress, deadline],
    });

    txHash = await walletClient.sendTransaction({
      to: AERODROME_ROUTER,
      data: swapData,
      chain: undefined,
      account: wallet,
    });
  } else {
    const path = [tokenInAddr, tokenOutAddr];
    const swapData = encodeFunctionData({
      abi: UNISWAP_V2_ROUTER_ABI,
      functionName: "swapExactTokensForTokens",
      args: [amountInWei, amountOutMin, path, walletAddress, deadline],
    });

    txHash = await walletClient.sendTransaction({
      to: UNISWAP_V2_ROUTER,
      data: swapData,
      chain: undefined,
      account: wallet,
    });
  }

  // Wait for receipt
  const receipt = await client.waitForTransactionReceipt({ hash: txHash });

  // Record budget spend
  budget.record({
    hash: txHash,
    chain: chainName,
    amount: usdEstimate,
    timestamp: Date.now(),
    description: `Swap ${amountIn} ${symbolIn} -> ${symbolOut} via ${dex}`,
  });

  return {
    success: true,
    txHash,
    dex,
    chain: chainName,
    tokenIn: {
      address: tokenInAddr,
      symbol: symbolIn,
      amount: amountInWei.toString(),
      amountFormatted: amountIn,
    },
    tokenOut: {
      address: tokenOutAddr,
      symbol: symbolOut,
      expectedAmount: expectedOut.toString(),
      expectedFormatted: formatUnits(expectedOut, decimalsOut),
      minAmount: amountOutMin.toString(),
    },
    slippage: `${slippage}%`,
    gasUsed: receipt.gasUsed.toString(),
    blockNumber: receipt.blockNumber.toString(),
    status: receipt.status,
  };
}

export const swapExecuteTool: DefiToolDefinition = {
  name: "defi-swap-execute",
  description:
    "Execute a token swap through Aerodrome (Base) or Uniswap V2 (Ethereum). Budget-gated: checks spending limits before execution. Handles token approval automatically.",
  inputSchema,
  handler,
};
