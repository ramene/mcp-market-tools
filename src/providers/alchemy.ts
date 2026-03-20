import type { ChainName, ProviderConfig, RpcProviderResult } from "../lib/types.js";

const ALCHEMY_ENDPOINTS: Partial<Record<ChainName, string>> = {
  ethereum: "https://eth-mainnet.g.alchemy.com/v2",
  "base-mainnet": "https://base-mainnet.g.alchemy.com/v2",
  "base-sepolia": "https://base-sepolia.g.alchemy.com/v2",
};

const SUPPORTED_CHAINS: ChainName[] = ["ethereum", "base-mainnet", "base-sepolia"];

export function getAlchemyConfig(apiKey?: string): ProviderConfig {
  return {
    name: "alchemy",
    apiKey,
    chains: SUPPORTED_CHAINS,
  };
}

export function getAlchemyRpc(
  chain: ChainName,
  apiKey: string,
): RpcProviderResult | null {
  const base = ALCHEMY_ENDPOINTS[chain];
  if (!base) return null;
  return {
    url: `${base}/${apiKey}`,
    provider: "alchemy",
    chain,
  };
}

export function supportsChain(chain: ChainName): boolean {
  return SUPPORTED_CHAINS.includes(chain);
}
