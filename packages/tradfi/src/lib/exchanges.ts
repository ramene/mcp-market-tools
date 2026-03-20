/**
 * Exchange client abstraction — provides a uniform interface
 * across IBKR, KuCoin, and future exchanges.
 *
 * Each exchange module handles its own authentication,
 * rate limiting, and API-specific quirks.
 */

import type { ExchangeId, PriceQuote, Order, OrderSide, OrderType, AssetClass } from "./types.js";

export interface ExchangeClient {
  id: ExchangeId;
  name: string;
  paper: boolean;
  connected: boolean;
  assetClasses: AssetClass[];

  connect(): Promise<void>;
  disconnect(): Promise<void>;

  getQuote(symbol: string): Promise<PriceQuote>;
  getQuotes(symbols: string[]): Promise<PriceQuote[]>;

  placeOrder(params: {
    symbol: string;
    side: OrderSide;
    type: OrderType;
    quantity: number;
    price?: number;
  }): Promise<Order>;

  getOrder(orderId: string): Promise<Order>;
  cancelOrder(orderId: string): Promise<Order>;
  getPositions(): Promise<Record<string, unknown>[]>;
}

// ── Exchange registry ──
const exchanges = new Map<ExchangeId, ExchangeClient>();

export function registerExchange(client: ExchangeClient): void {
  exchanges.set(client.id, client);
}

export function getExchange(id: ExchangeId): ExchangeClient | undefined {
  return exchanges.get(id);
}

export function listExchanges(): ExchangeId[] {
  return [...exchanges.keys()];
}

// ── KuCoin configuration ──
export interface KuCoinConfig {
  apiKey: string;
  apiSecret: string;
  apiPassphrase: string;
  sandbox: boolean;
}

export const KUCOIN_ENDPOINTS = {
  production: "https://api.kucoin.com",
  sandbox: "https://openapi-sandbox.kucoin.com",
} as const;

// ── IBKR configuration ──
export interface IBKRConfig {
  host: string; // localhost for TWS, or Client Portal gateway
  port: number; // 7497 paper, 7496 live
  clientId: number;
  paper: boolean;
}

export const IBKR_DEFAULTS = {
  paper: { host: "127.0.0.1", port: 7497, clientId: 1, paper: true },
  live: { host: "127.0.0.1", port: 7496, clientId: 1, paper: false },
} as const;

// ── Market data source priority ──
export const DATA_SOURCE_PRIORITY = [
  "ibkr",       // Best real-time data (with subscription)
  "polygon",    // Good real-time alternative
  "tradingview", // Excellent charting, limited API
  "alpha-vantage", // Free tier available
  "coingecko",  // Crypto prices
  "defillama",  // DeFi protocol data
  "fred",       // Macro data
  "sec-edgar",  // Corporate filings
] as const;
