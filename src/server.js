import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { fileURLToPath } from 'node:url';
import { TOOL_DEFINITIONS } from '../tools/registry.js';

/**
 * Create and configure an MCP server exposing all AEGIS-AI weather & travel tools.
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {McpServer}
 */
export function createWeatherMcpServer(options = {}) {
  const server = new McpServer({
    name: 'aegis-global-weather',
    version: '1.0.0',
  });

  for (const tool of TOOL_DEFINITIONS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
      },
      async (args) => {
        const result = await tool.handler(args, options);
        const text = typeof result === 'string' ? result : JSON.stringify(result);
        const isError =
          text.startsWith('Error:') ||
          text.startsWith('Failed to fetch') ||
          text.startsWith('Could not find') ||
          text.startsWith('Please provide');

        return {
          content: [{ type: 'text', text }],
          ...(isError ? { isError: true } : {}),
        };
      }
    );
  }

  return server;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const server = createWeatherMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
