import { DEFAULT_RPC } from "../lib/chains.js";
import type { ChainName, ProviderConfig, RpcProviderResult } from "../lib/types.js";

// Direct RPC supports all chains via public endpoints
const SUPPORTED_CHAINS: ChainName[] = [
  "ethereum",
  "base-mainnet",
  "base-sepolia",
  "skale-bite",
  "skale-base",
];

// Custom endpoint overrides (set via config)
const customEndpoints = new Map<ChainName, string>();

export function setCustomEndpoint(chain: ChainName, url: string): void {
  customEndpoints.set(chain, url);
}

export function getDirectRpcConfig(): ProviderConfig {
  return {
    name: "direct",
    chains: SUPPORTED_CHAINS,
  };
}

export function getDirectRpc(chain: ChainName): RpcProviderResult | null {
  const custom = customEndpoints.get(chain);
  const url = custom ?? DEFAULT_RPC[chain];
  if (!url) return null;
  return {
    url,
    provider: "direct",
    chain,
  };
}

export function supportsChain(chain: ChainName): boolean {
  return SUPPORTED_CHAINS.includes(chain);
}
