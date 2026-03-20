import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import type { Address, Hex } from "viem";

export interface WalletInfo {
  address: Address;
  type: "local" | "cdp";
}

let wallet: PrivateKeyAccount | null = null;
let walletType: "local" | "cdp" = "local";

export function initWallet(config: {
  privateKey?: Hex;
  type?: "local" | "cdp";
}): WalletInfo | null {
  if (config.privateKey) {
    wallet = privateKeyToAccount(config.privateKey);
    walletType = config.type ?? "local";
    return { address: wallet.address, type: walletType };
  }
  return null;
}

export function getWallet(): PrivateKeyAccount | null {
  return wallet;
}

export function getWalletAddress(): Address | null {
  return wallet?.address ?? null;
}

export function getWalletInfo(): WalletInfo | null {
  if (!wallet) return null;
  return { address: wallet.address, type: walletType };
}

export function requireWallet(): PrivateKeyAccount {
  if (!wallet) {
    throw new Error(
      "No wallet configured. Set DEFI_PRIVATE_KEY environment variable or configure via wallet settings.",
    );
  }
  return wallet;
}
