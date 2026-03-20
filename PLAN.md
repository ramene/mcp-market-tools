# MCP DeFi Tools — Autonomous Income via On-Chain Intelligence

> Build a production DeFi MCP server, connect it to the want engine, and let the system discover how to generate income from on-chain activity. Deep end, no floor.

## What This Is

A standalone MCP server wrapping DeFi primitives: token operations, AMM interaction, liquidity management, MEV detection, and on-chain analytics. Published as `@think-arch/mcp-defi-tools`. Connected to the autoresearch want engine via the preference model (income_automation: 2.0x, financial_markets: 1.8x, blockchain_security: 1.6x).

The system discovers what skills it needs to generate income from DeFi. We don't tell it what to build — we throw it in the deep end with the tools and let it figure out how to swim.

## Existing Infrastructure (from builds.karve.ai)

| Component | Status | Location |
|-----------|--------|----------|
| BASE chain USDC payments | Production | `apps/web/app/api/x402/` |
| SKALE BITE V2 encryption | Production | `apps/web/app/api/bite/` |
| CDP server-side wallet | Production | Coinbase Developer Platform |
| wagmi + viem | Installed | `packages/` dependencies |
| x402 micropayment protocol | Production | HTTP 402 gated endpoints |
| Agent Commerce Protocol | Production | 25 registered offerings |

## Architecture

```
@think-arch/mcp-defi-tools (standalone npm package)
├── src/
│   ├── server.ts                    — MCP server (stdio + HTTP)
│   ├── providers/
│   │   ├── alchemy.ts              — Alchemy RPC provider
│   │   ├── infura.ts               — Infura RPC provider
│   │   └── direct-rpc.ts           — Direct RPC (any endpoint)
│   ├── tools/
│   │   ├── chain-info.ts           — Chain metadata, gas prices, block info
│   │   ├── wallet-balance.ts       — Check balances across chains
│   │   ├── token-info.ts           — ERC-20 token metadata, supply, holders
│   │   ├── token-deploy.ts         — Deploy ERC-20 on testnet/mainnet
│   │   ├── swap-quote.ts           — Get swap quotes from AMM (Aerodrome, Uniswap)
│   │   ├── swap-execute.ts         — Execute swaps (budget-gated)
│   │   ├── pool-info.ts            — AMM pool data (TVL, volume, fees, APR)
│   │   ├── pool-monitor.ts         — Watch pool for price/volume changes
│   │   ├── liquidity-add.ts        — Add liquidity to AMM pool
│   │   ├── liquidity-remove.ts     — Remove liquidity
│   │   ├── tx-analyze.ts           — Analyze transaction for MEV patterns
│   │   ├── mempool-watch.ts        — Monitor mempool for frontrunning opportunities
│   │   ├── frontrun-detect.ts      — Detect frontrunning on historical txs
│   │   ├── arbitrage-scan.ts       — Cross-pool/cross-DEX arbitrage detection
│   │   ├── gas-optimize.ts         — Gas price optimization strategies
│   │   ├── portfolio-track.ts      — Track portfolio value across chains
│   │   ├── yield-compare.ts        — Compare yield opportunities across protocols
│   │   ├── skale-bite-audit.ts     — Audit SKALE BITE encryption for vulnerabilities
│   │   └── budget-gate.ts          — Transaction budget enforcement
│   ├── lib/
│   │   ├── client.ts               — Multi-chain client (viem)
│   │   ├── wallet.ts               — CDP wallet or local key management
│   │   ├── budget.ts               — Per-session, per-day, per-chain spending limits
│   │   ├── chains.ts               — Chain configs (BASE, SKALE, Ethereum, testnets)
│   │   └── types.ts                — Shared types
│   └── index.ts                    — Tool registry + server bootstrap
├── test/
│   ├── testnet/                     — BASE Sepolia + SKALE testnet scenarios
│   └── mainnet/                     — Read-only mainnet analysis tests
├── package.json
├── tsconfig.json
└── README.md
```

## Supported Chains

| Chain | Chain ID | RPC | Use Case |
|-------|----------|-----|----------|
| BASE Mainnet | 8453 | Alchemy/Infura/Public | Production swaps, Aerodrome |
| BASE Sepolia | 84532 | Alchemy | Testnet — safe experimentation |
| SKALE BITE V2 | 103698795 | SKALE RPC | Gasless, encryption research |
| SKALE Base Mainnet | 1187947933 | SKALE RPC | Gasless transactions |
| Ethereum Mainnet | 1 | Alchemy/Infura | Reference pricing, Uniswap |

## Tool Categories (~20 tools)

### Read-Only (free, no gas)
- `defi-chain-info` — block number, gas price, chain metadata
- `defi-wallet-balance` — ETH/USDC/any token balance
- `defi-token-info` — ERC-20 metadata, supply, top holders
- `defi-pool-info` — AMM pool TVL, volume, fees, token pair
- `defi-pool-monitor` — Watch pool state changes over time
- `defi-tx-analyze` — Decode and analyze any transaction
- `defi-frontrun-detect` — Analyze historical txs for MEV/sandwich patterns
- `defi-arbitrage-scan` — Cross-DEX price discrepancies
- `defi-yield-compare` — Yield opportunities across protocols
- `defi-portfolio-track` — Portfolio value + P&L
- `defi-skale-bite-audit` — SKALE BITE encryption analysis

### Write (gas costs, budget-gated)
- `defi-swap-quote` — Get swap quotes (read-only)
- `defi-swap-execute` — Execute swap on AMM (budget-gated)
- `defi-token-deploy` — Deploy ERC-20 (testnet default)
- `defi-liquidity-add` — Provide liquidity to pool
- `defi-liquidity-remove` — Withdraw liquidity
- `defi-gas-optimize` — Suggest optimal gas for transaction

### Meta
- `defi-budget-status` — Check remaining transaction budget
- `defi-mempool-watch` — Monitor pending transactions (MEV research)

## Budget System

Same pattern as EaaS + supervisor:
```json
{
  "budget": {
    "per_transaction_max": "$5.00",
    "per_session_max": "$50.00",
    "per_day_max": "$100.00",
    "per_chain": {
      "base-mainnet": "$50.00/day",
      "base-sepolia": "unlimited",
      "skale": "unlimited (gasless)"
    },
    "require_approval_above": "$20.00"
  }
}
```

## RPC Provider Configuration

```json
{
  "providers": {
    "alchemy": {
      "api_key": "from credentials",
      "chains": ["base-mainnet", "base-sepolia", "ethereum"]
    },
    "infura": {
      "api_key": "from credentials",
      "chains": ["base-mainnet", "ethereum"]
    },
    "direct": {
      "base-mainnet": "https://mainnet.base.org",
      "skale-bite": "https://mainnet.skalenodes.com/v1/...",
      "base-sepolia": "https://sepolia.base.org"
    }
  },
  "default_provider": "direct",
  "fallback_order": ["alchemy", "infura", "direct"]
}
```

## Integration with Want Engine

Once the MCP is registered in `~/.claude.json`, the world-model builder detects it:
```json
{
  "mcp_domains": [{
    "mcp_server": "defi-tools",
    "domain": "defi_trading",
    "subdomains": ["token_operations", "amm_trading", "liquidity_management", "mev_research", "yield_optimization"],
    "tool_count": 20,
    "existing_skills": [],
    "gap": "Active MCP with no autoresearch skills — domain entirely uncovered"
  }]
}
```

The want engine computes: DeFi MCP (20 tools) × 0 skills × 1.8 preference boost = high-scoring actionable want. Skill genesis creates DeFi skills. Autoresearch evaluates them against on-chain testnet scenarios. The system learns to swim.

## Execution

### Phase 1: Core MCP Server
- viem multi-chain client
- Provider abstraction (Alchemy/Infura/Direct)
- Budget gate system
- Read-only tools: chain-info, wallet-balance, token-info, pool-info
- TypeScript, published to npm

### Phase 2: AMM Tools
- Aerodrome integration (BASE chain primary DEX)
- swap-quote, swap-execute (budget-gated)
- pool-monitor, liquidity-add/remove
- yield-compare across protocols

### Phase 3: MEV Research Tools
- tx-analyze (decode historical transactions)
- frontrun-detect (pattern matching on tx sequences)
- mempool-watch (pending transaction monitoring)
- arbitrage-scan (cross-DEX price gaps)
- skale-bite-audit (encryption vulnerability research)

### Phase 4: Want Engine Integration
- Register MCP globally
- World-model detects DeFi domain
- Want engine identifies income gaps
- Skill genesis creates DeFi skills autonomously
- Autoresearch evaluates against testnet scenarios
- Reflection measures: did on-chain performance improve?

### Phase 5: Income Chains
- Chain: arbitrage-scan → swap-execute → portfolio-track
- Chain: pool-monitor → liquidity-add → yield-compare → rebalance
- Chain: frontrun-detect → skale-bite-audit → bug-bounty-report
- All budget-gated, all autonomous, all preference-boosted

## Success Criteria

- [ ] MCP server published to npm as `@think-arch/mcp-defi-tools`
- [ ] 20+ tools across read-only, write, and meta categories
- [ ] Multi-provider RPC (Alchemy, Infura, Direct) with fallback
- [ ] Budget system prevents unbounded on-chain spend
- [ ] Testnet scenarios pass (BASE Sepolia + SKALE testnet)
- [ ] Want engine detects DeFi domain and creates skills autonomously
- [ ] At least 1 DeFi skill reaches 70%+ through autoresearch
- [ ] At least 1 income-generating chain executes successfully
- [ ] SKALE BITE audit produces publishable security findings

## Cost

| Component | Cost |
|-----------|------|
| Alchemy API (free tier) | $0/month (25M compute units) |
| Infura API (free tier) | $0/month (100K requests/day) |
| BASE Sepolia testnet gas | $0 |
| SKALE gas (sFUEL) | $0 (gasless by design) |
| BASE Mainnet gas (when ready) | Budget-gated |
| npm publish | $0 |
| Autoresearch optimization | Included in existing $91/month |

**Workspace**: `~/.remote/@plans/mcp-defi-tools-autonomous-income`
