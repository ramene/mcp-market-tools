#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { ALL_TOOLS, setGlobalClientConfig, initWallet } from "./index.js";
import type { ProviderName } from "./lib/types.js";

// ── Environment configuration ──
const config = {
  provider: (process.env.DEFI_PROVIDER ?? "direct") as ProviderName,
  alchemyKey: process.env.ALCHEMY_API_KEY,
  infuraKey: process.env.INFURA_API_KEY,
  privateKey: process.env.DEFI_PRIVATE_KEY as `0x${string}` | undefined,
};

// Initialize client config
setGlobalClientConfig({
  provider: config.provider,
  alchemyKey: config.alchemyKey,
  infuraKey: config.infuraKey,
  privateKey: config.privateKey,
});

// Initialize wallet if key provided
if (config.privateKey) {
  const wallet = initWallet({ privateKey: config.privateKey });
  if (wallet) {
    process.stderr.write(`Wallet initialized: ${wallet.address}\n`);
  }
}

// ── Create MCP server ──
const server = new McpServer({
  name: "defi-tools",
  version: "0.1.0",
});

// ── Register all tools ──
for (const tool of ALL_TOOLS) {
  // MCP SDK expects (name, schema, handler) format
  server.tool(
    tool.name,
    tool.description,
    tool.inputSchema as Record<string, unknown>,
    async (args: Record<string, unknown>) => {
      try {
        const result = await tool.handler(args);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ error: message }),
            },
          ],
          isError: true,
        };
      }
    },
  );
}

// ── Start server ──
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write(
    `DeFi MCP server started (${ALL_TOOLS.length} tools registered)\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`Fatal: ${error}\n`);
  process.exit(1);
});
