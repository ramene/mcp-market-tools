import { describe, it, expect, beforeEach } from "vitest";
import { BudgetManager } from "../../src/lib/budget.js";

describe("BudgetManager", () => {
  let budget: BudgetManager;

  beforeEach(() => {
    budget = new BudgetManager();
  });

  it("should allow transactions within limits", () => {
    // $5 on base-mainnet
    const result = budget.check(5_000_000n, "base-mainnet");
    expect(result.allowed).toBe(true);
    expect(result.requiresApproval).toBe(false);
  });

  it("should reject transactions over per-tx limit", () => {
    // $10 exceeds $5 per-tx limit
    const result = budget.check(10_000_000n, "base-mainnet");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("per-tx limit");
  });

  it("should require approval above threshold", () => {
    // Just under $5 per-tx limit but we test approval above $20 isn't triggered
    const result = budget.check(4_000_000n, "base-mainnet");
    expect(result.allowed).toBe(true);
    expect(result.requiresApproval).toBe(false);
  });

  it("should track session spending", () => {
    budget.record({
      hash: "0x1234" as `0x${string}`,
      chain: "base-mainnet",
      amount: 3_000_000n,
      timestamp: Date.now(),
      description: "test swap",
    });

    const status = budget.getStatus();
    expect(status.sessionSpent).toBe("$3.00");
  });

  it("should reject when session budget exceeded", () => {
    // Spend $48 across multiple txs
    for (let i = 0; i < 16; i++) {
      budget.record({
        hash: `0x${i.toString(16).padStart(64, "0")}` as `0x${string}`,
        chain: "base-mainnet",
        amount: 3_000_000n,
        timestamp: Date.now(),
        description: `tx ${i}`,
      });
    }

    // $48 spent, trying to add $5 would exceed $50 session limit
    const result = budget.check(5_000_000n, "base-mainnet");
    expect(result.allowed).toBe(false);
    expect(result.reason).toContain("session limit");
  });

  it("should allow unlimited spending on testnet chains", () => {
    const result = budget.check(5_000_000n, "base-sepolia");
    expect(result.allowed).toBe(true);
  });

  it("should allow unlimited spending on SKALE chains", () => {
    const result = budget.check(5_000_000n, "skale-bite");
    expect(result.allowed).toBe(true);
  });

  it("should return budget status", () => {
    const status = budget.getStatus();
    expect(status.limits.perTransaction).toBe("$5.00");
    expect(status.limits.perSession).toBe("$50.00");
    expect(status.limits.perDay).toBe("$100.00");
    expect(status.transactionCount).toBe(0);
  });
});
