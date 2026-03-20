import { type Chain, defineChain } from "viem";
import { base, baseSepolia, mainnet } from "viem/chains";
import type { ChainId, ChainName } from "./types.js";

// ── SKALE chain definitions ──
export const skaleBiteV2 = defineChain({
  id: 103698795 as number,
  name: "SKALE BITE V2",
  nativeCurrency: { name: "sFUEL", symbol: "sFUEL", decimals: 18 },
  rpcUrls: {
    default: {
      http: [
        "https://mainnet.skalenodes.com/v1/green-giddy-denebola",
      ],
    },
  },
  blockExplorers: {
    default: {
      name: "SKALE Explorer",
      url: "https://green-giddy-denebola.explorer.mainnet.skalenodes.com",
    },
  },
});

export const skaleBase = defineChain({
  id: 1187947933 as number,
  name: "SKALE Base Mainnet",
  nativeCurrency: { name: "sFUEL", symbol: "sFUEL", decimals: 18 },
  rpcUrls: {
    default: {
      http: [
        "https://mainnet.skalenodes.com/v1/fit-betelgeuse",
      ],
    },
  },
  blockExplorers: {
    default: {
      name: "SKALE Explorer",
      url: "https://fit-betelgeuse.explorer.mainnet.skalenodes.com",
    },
  },
});

// ── Chain registry ──
export const CHAIN_MAP: Record<ChainName, Chain> = {
  ethereum: mainnet,
  "base-mainnet": base,
  "base-sepolia": baseSepolia,
  "skale-bite": skaleBiteV2,
  "skale-base": skaleBase,
};

export const CHAIN_ID_MAP: Record<ChainId, ChainName> = {
  1: "ethereum",
  8453: "base-mainnet",
  84532: "base-sepolia",
  103698795: "skale-bite",
  1187947933: "skale-base",
};

export const CHAIN_NAMES = Object.keys(CHAIN_MAP) as ChainName[];

export function getChain(name: ChainName): Chain {
  return CHAIN_MAP[name];
}

export function getChainByIdNum(id: number): ChainName | undefined {
  return CHAIN_ID_MAP[id as ChainId];
}

// ── Default RPC endpoints (public, no API key needed) ──
export const DEFAULT_RPC: Record<ChainName, string> = {
  ethereum: "https://eth.llamarpc.com",
  "base-mainnet": "https://mainnet.base.org",
  "base-sepolia": "https://sepolia.base.org",
  "skale-bite": skaleBiteV2.rpcUrls.default.http[0],
  "skale-base": skaleBase.rpcUrls.default.http[0],
};

// ── Well-known token addresses ──
export const TOKENS: Record<string, Record<ChainName, `0x${string}` | null>> = {
  USDC: {
    ethereum: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    "base-mainnet": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    "base-sepolia": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    "skale-bite": null,
    "skale-base": null,
  },
  WETH: {
    ethereum: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    "base-mainnet": "0x4200000000000000000000000000000000000006",
    "base-sepolia": "0x4200000000000000000000000000000000000006",
    "skale-bite": null,
    "skale-base": null,
  },
};
