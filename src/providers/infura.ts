import type { ChainName, ProviderConfig, RpcProviderResult } from "../lib/types.js";

const INFURA_ENDPOINTS: Partial<Record<ChainName, string>> = {
  ethereum: "https://mainnet.infura.io/v3",
  "base-mainnet": "https://base-mainnet.infura.io/v3",
};

const SUPPORTED_CHAINS: ChainName[] = ["ethereum", "base-mainnet"];

export function getInfuraConfig(apiKey?: string): ProviderConfig {
  return {
    name: "infura",
    apiKey,
    chains: SUPPORTED_CHAINS,
  };
}

export function getInfuraRpc(
  chain: ChainName,
  apiKey: string,
): RpcProviderResult | null {
  const base = INFURA_ENDPOINTS[chain];
  if (!base) return null;
  return {
    url: `${base}/${apiKey}`,
    provider: "infura",
    chain,
  };
}

export function supportsChain(chain: ChainName): boolean {
  return SUPPORTED_CHAINS.includes(chain);
}
