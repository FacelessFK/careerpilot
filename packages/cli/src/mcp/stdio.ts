import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CliIo } from '../io.js';
import { loggerFor, openFor } from '../context.js';
import { createMcpServer } from './server.js';

/**
 * Starts the MCP server on stdio. stdout carries only protocol messages; every log line goes
 * to stderr. Resolves when the client disconnects.
 */
export async function runStdioServer(io: CliIo): Promise<void> {
  const log = loggerFor(io);
  const server = createMcpServer(() => openFor(io));
  const transport = new StdioServerTransport();
  const closed = new Promise<void>((resolve) => {
    server.server.onclose = () => resolve();
    process.stdin.on('end', () => resolve());
  });
  await server.connect(transport);
  log.info('CareerPilot MCP server started');
  await closed;
  await server.close();
}
