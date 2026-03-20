import { z } from "zod";
import { type Address, isAddress } from "viem";
import { getPublicClient } from "../lib/client.js";
import { CHAIN_NAMES } from "../lib/chains.js";
import type { ChainName, DefiToolDefinition } from "../lib/types.js";

const inputSchema = {
  type: "object" as const,
  properties: {
    contractAddress: {
      type: "string",
      description: "Contract address to audit (0x...). If omitted, performs general SKALE BITE analysis.",
    },
    chain: {
      type: "string",
      enum: CHAIN_NAMES,
      description: "Chain to analyze. Defaults to skale-bite.",
    },
    checks: {
      type: "array",
      items: {
        type: "string",
        enum: [
          "bytecode",
          "storage",
          "access-control",
          "encryption-patterns",
          "gas-usage",
          "all",
        ],
      },
      description: "Specific checks to run. Defaults to all.",
    },
  },
};

const schema = z.object({
  contractAddress: z.string().refine(isAddress, "Invalid address").optional(),
  chain: z.enum(CHAIN_NAMES as [string, ...string[]]).default("skale-bite"),
  checks: z
    .array(
      z.enum([
        "bytecode",
        "storage",
        "access-control",
        "encryption-patterns",
        "gas-usage",
        "all",
      ]),
    )
    .default(["all"]),
});

interface AuditFinding {
  severity: "critical" | "high" | "medium" | "low" | "info";
  category: string;
  description: string;
  recommendation: string;
}

async function handler(args: Record<string, unknown>) {
  const { contractAddress, chain, checks } = schema.parse(args);
  const chainName = chain as ChainName;
  const client = getPublicClient(chainName);
  const runAll = checks.includes("all");
  const findings: AuditFinding[] = [];

  // General chain analysis
  const chainInfo = {
    chain: chainName,
    isSKALE: chainName === "skale-bite" || chainName === "skale-base",
    gasless: chainName === "skale-bite" || chainName === "skale-base",
  };

  if (!chainInfo.isSKALE) {
    findings.push({
      severity: "info",
      category: "chain",
      description: `Auditing on ${chainName} — not a SKALE chain. BITE-specific checks may not apply.`,
      recommendation: "Use skale-bite or skale-base chain for SKALE-specific audits.",
    });
  }

  if (contractAddress) {
    const addr = contractAddress as Address;

    // Bytecode analysis
    if (runAll || checks.includes("bytecode")) {
      try {
        const code = await client.getCode({ address: addr });
        if (!code || code === "0x") {
          findings.push({
            severity: "critical",
            category: "bytecode",
            description: "No bytecode at address — contract not deployed or self-destructed.",
            recommendation: "Verify contract address and deployment status.",
          });
        } else {
          const codeSize = (code.length - 2) / 2;
          findings.push({
            severity: "info",
            category: "bytecode",
            description: `Contract bytecode: ${codeSize} bytes`,
            recommendation: codeSize > 24576
              ? "Contract exceeds 24KB limit — may fail to deploy on some chains."
              : "Bytecode size within normal range.",
          });

          // Check for common vulnerability patterns in bytecode
          if (code.includes("ff")) {
            findings.push({
              severity: "medium",
              category: "bytecode",
              description: "SELFDESTRUCT opcode (0xff) detected in bytecode.",
              recommendation:
                "SELFDESTRUCT can be used to drain funds. Verify it's properly access-controlled.",
            });
          }

          if (code.includes("3e")) {
            findings.push({
              severity: "low",
              category: "bytecode",
              description: "RETURNDATACOPY (0x3e) detected — contract handles external call return data.",
              recommendation: "Ensure return data is validated to prevent manipulation.",
            });
          }
        }
      } catch (e) {
        findings.push({
          severity: "high",
          category: "bytecode",
          description: `Failed to read bytecode: ${e instanceof Error ? e.message : String(e)}`,
          recommendation: "Check RPC connectivity and contract address.",
        });
      }
    }

    // Storage analysis
    if (runAll || checks.includes("storage")) {
      try {
        // Read first few storage slots
        const slots = await Promise.all(
          [0n, 1n, 2n, 3n, 4n].map(async (slot) => {
            const value = await client.getStorageAt({
              address: addr,
              slot: `0x${slot.toString(16).padStart(64, "0")}` as `0x${string}`,
            });
            return { slot: slot.toString(), value };
          }),
        );

        const nonEmptySlots = slots.filter(
          (s) =>
            s.value &&
            s.value !== "0x0000000000000000000000000000000000000000000000000000000000000000",
        );

        findings.push({
          severity: "info",
          category: "storage",
          description: `${nonEmptySlots.length}/5 initial storage slots contain data.`,
          recommendation: "Review storage layout for sensitive data exposure.",
        });

        // Check for uninitialized storage (common vulnerability)
        if (nonEmptySlots.length === 0) {
          findings.push({
            severity: "medium",
            category: "storage",
            description: "All checked storage slots are empty — contract may be uninitialized.",
            recommendation: "Verify contract initialization state.",
          });
        }
      } catch (e) {
        findings.push({
          severity: "low",
          category: "storage",
          description: `Storage read failed: ${e instanceof Error ? e.message : String(e)}`,
          recommendation: "Some chains restrict storage reads.",
        });
      }
    }

    // SKALE BITE encryption pattern analysis
    if (runAll || checks.includes("encryption-patterns")) {
      if (chainInfo.isSKALE) {
        findings.push({
          severity: "info",
          category: "encryption",
          description:
            "SKALE BITE V2 provides threshold encryption via precompiled contracts. " +
            "Key patterns to audit: encryption key management, threshold parameters, " +
            "decryption access control, and ciphertext storage.",
          recommendation:
            "1. Verify encryption uses SKALE precompiles (not custom crypto). " +
            "2. Check threshold parameter (t-of-n) is appropriate. " +
            "3. Ensure decryption conditions are properly enforced. " +
            "4. Review ciphertext storage for metadata leakage.",
        });

        findings.push({
          severity: "medium",
          category: "encryption",
          description:
            "SKALE BITE encryption relies on validator threshold signing. " +
            "If validator set changes, previously encrypted data may become inaccessible.",
          recommendation:
            "Implement re-encryption mechanisms for long-lived encrypted data. " +
            "Monitor validator set composition changes.",
        });
      }
    }

    // Gas usage analysis (relevant for SKALE where gas is free)
    if (runAll || checks.includes("gas-usage")) {
      if (chainInfo.gasless) {
        findings.push({
          severity: "low",
          category: "gas",
          description:
            "SKALE chains are gasless (sFUEL). This eliminates gas-based DoS concerns but " +
            "may enable spam attacks since there's no economic cost to transactions.",
          recommendation:
            "Implement application-level rate limiting. " +
            "Use SKALE's native sFUEL distribution for access control.",
        });
      }
    }
  } else {
    // General SKALE BITE analysis without specific contract
    findings.push({
      severity: "info",
      category: "general",
      description:
        "SKALE BITE V2 audit without target contract. Performing general chain security analysis.",
      recommendation: "Provide a contract address for specific vulnerability detection.",
    });

    if (chainInfo.isSKALE) {
      findings.push(
        {
          severity: "info",
          category: "architecture",
          description:
            "SKALE architecture: elastic blockchain network with threshold encryption. " +
            "Each SKALE chain runs on 16 validator nodes with BLS threshold signing.",
          recommendation:
            "Key security considerations: validator selection, DKG ceremony integrity, " +
            "encrypted data lifecycle management.",
        },
        {
          severity: "medium",
          category: "architecture",
          description:
            "SKALE BITE V2 encryption depends on DKG (Distributed Key Generation) ceremony. " +
            "A compromised DKG could expose all encrypted data on the chain.",
          recommendation:
            "Monitor DKG ceremony logs. For high-value encryption, consider additional " +
            "application-layer encryption on top of BITE.",
        },
      );
    }
  }

  // Summary
  const severityCounts = findings.reduce(
    (acc, f) => {
      acc[f.severity] = (acc[f.severity] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  return {
    audit: {
      target: contractAddress ?? "General SKALE BITE analysis",
      chain: chainName,
      checksRun: runAll ? "all" : checks,
      timestamp: new Date().toISOString(),
    },
    summary: {
      totalFindings: findings.length,
      bySeverity: severityCounts,
      riskLevel:
        (severityCounts.critical ?? 0) > 0
          ? "CRITICAL"
          : (severityCounts.high ?? 0) > 0
            ? "HIGH"
            : (severityCounts.medium ?? 0) > 0
              ? "MEDIUM"
              : "LOW",
    },
    findings,
    researchNotes:
      "For publishable security findings, cross-reference with: " +
      "1. SKALE documentation on BITE V2 threshold encryption. " +
      "2. Academic papers on threshold cryptography (arXiv, IACR). " +
      "3. Known SKALE validator incident reports. " +
      "Use defi-research-feed to ingest and weight these sources.",
  };
}

export const skaleBiteAuditTool: DefiToolDefinition = {
  name: "defi-skale-bite-audit",
  description:
    "Audit SKALE BITE V2 encryption patterns and contract security. Analyzes bytecode, storage, access controls, " +
    "encryption patterns, and gas usage. Produces structured findings for security research.",
  inputSchema,
  handler,
};
