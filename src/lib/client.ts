import {
  createPublicClient,
  createWalletClient,
  http,
  type PublicClient,
  type WalletClient,
  type Transport,
  type Chain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { CHAIN_MAP, DEFAULT_RPC } from "./chains.js";
import type { ChainName, ProviderName } from "./types.js";

// ── Provider URL resolution ──
function resolveRpcUrl(
  chain: ChainName,
  provider?: ProviderName,
  apiKey?: string,
): string {
  if (provider === "alchemy" && apiKey) {
    const alchemyChains: Partial<Record<ChainName, string>> = {
      ethereum: `https://eth-mainnet.g.alchemy.com/v2/${apiKey}`,
      "base-mainnet": `https://base-mainnet.g.alchemy.com/v2/${apiKey}`,
      "base-sepolia": `https://base-sepolia.g.alchemy.com/v2/${apiKey}`,
    };
    if (alchemyChains[chain]) return alchemyChains[chain];
  }

  if (provider === "infura" && apiKey) {
    const infuraChains: Partial<Record<ChainName, string>> = {
      ethereum: `https://mainnet.infura.io/v3/${apiKey}`,
      "base-mainnet": `https://base-mainnet.infura.io/v3/${apiKey}`,
    };
    if (infuraChains[chain]) return infuraChains[chain];
  }

  return DEFAULT_RPC[chain];
}

// ── Client cache ──
const publicClients = new Map<string, PublicClient>();
const walletClients = new Map<string, WalletClient>();

export interface ClientConfig {
  provider?: ProviderName;
  alchemyKey?: string;
  infuraKey?: string;
  privateKey?: `0x${string}`;
}

// ── Global config (set once at server startup) ──
let globalConfig: ClientConfig = {};

export function setGlobalClientConfig(config: ClientConfig): void {
  globalConfig = config;
  // Clear caches when config changes
  publicClients.clear();
  walletClients.clear();
}

export function getGlobalClientConfig(): ClientConfig {
  return globalConfig;
}

// ── Public client (read-only) ──
export function getPublicClient(
  chain: ChainName,
  config?: ClientConfig,
): PublicClient {
  const cfg = config ?? globalConfig;
  const provider = cfg.provider ?? "direct";
  const apiKey =
    provider === "alchemy"
      ? cfg.alchemyKey
      : provider === "infura"
        ? cfg.infuraKey
        : undefined;

  const cacheKey = `${chain}:${provider}:${apiKey ?? "none"}`;
  const cached = publicClients.get(cacheKey);
  if (cached) return cached;

  const url = resolveRpcUrl(chain, provider, apiKey);
  const viemChain = CHAIN_MAP[chain];

  const client = createPublicClient({
    chain: viemChain,
    transport: http(url),
  }) as PublicClient;

  publicClients.set(cacheKey, client);
  return client;
}

// ── Wallet client (write operations) ──
export function getWalletClient(
  chain: ChainName,
  config?: ClientConfig,
): WalletClient | null {
  const cfg = config ?? globalConfig;
  if (!cfg.privateKey) return null;

  const provider = cfg.provider ?? "direct";
  const cacheKey = `wallet:${chain}:${provider}`;
  const cached = walletClients.get(cacheKey);
  if (cached) return cached;

  const apiKey =
    provider === "alchemy"
      ? cfg.alchemyKey
      : provider === "infura"
        ? cfg.infuraKey
        : undefined;

  const url = resolveRpcUrl(chain, provider, apiKey);
  const viemChain = CHAIN_MAP[chain];
  const account = privateKeyToAccount(cfg.privateKey);

  const client = createWalletClient({
    account,
    chain: viemChain,
    transport: http(url),
  });

  walletClients.set(cacheKey, client);
  return client;
}

// ── Provider fallback ──
const FALLBACK_ORDER: ProviderName[] = ["alchemy", "infura", "direct"];

export async function getPublicClientWithFallback(
  chain: ChainName,
  config?: ClientConfig,
): Promise<PublicClient> {
  const cfg = config ?? globalConfig;

  for (const provider of FALLBACK_ORDER) {
    const apiKey =
      provider === "alchemy"
        ? cfg.alchemyKey
        : provider === "infura"
          ? cfg.infuraKey
          : undefined;

    // Skip providers without API keys (except direct)
    if (provider !== "direct" && !apiKey) continue;

    try {
      const client = getPublicClient(chain, { ...cfg, provider });
      // Quick health check
      await client.getBlockNumber();
      return client;
    } catch {
      continue;
    }
  }

  // Last resort: direct with default RPC
  return getPublicClient(chain, { ...cfg, provider: "direct" });
}
