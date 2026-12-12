import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { getProfile, listDrafts, proposeDraft } from './store.js';

export interface McpPrincipal { userId: string; clientId: string; scopes: string[] }

function build(p: McpPrincipal): McpServer {
  const server = new McpServer({ name: 'careerpilot-spike', version: '0.0.0' });
  const need = (s: string) => {
    if (!p.scopes.includes(s)) throw new Error(`missing scope ${s}`);
  };
  server.registerTool('get_synthetic_profile',
    { description: 'Read the signed-in user\'s synthetic candidate profile.', annotations: { readOnlyHint: true } },
    async () => { need('profile:read'); return { content: [{ type: 'text', text: JSON.stringify(getProfile(p.userId), null, 2) }] }; });
  server.registerTool('list_resume_drafts',
    { description: 'List resume drafts with their status.', annotations: { readOnlyHint: true } },
    async () => { need('profile:read'); return { content: [{ type: 'text', text: JSON.stringify(listDrafts(p.userId), null, 2) }] }; });
  server.registerTool('propose_resume_draft',
    {
      description: 'Propose a resume draft. It stays a proposal until the user approves it in the CareerPilot dashboard; the AI cannot approve.',
      inputSchema: { title: z.string().min(1).max(120), summary: z.string().min(1).max(1000), bullets: z.array(z.string().max(300)).max(12) },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    async (args) => {
      need('drafts:propose');
      const d = proposeDraft(p.userId, args, `host:${p.clientId}`);
      return { content: [{ type: 'text', text: `Draft ${d.id} saved as a proposal. The user must review and approve it in the dashboard.` }] };
    });
  return server;
}

export async function handleMcp(req: Request, p: McpPrincipal): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  const server = build(p);
  await server.connect(transport);
  return transport.handleRequest(req);
}

export const TOOL_NAMES = ['get_synthetic_profile', 'list_resume_drafts', 'propose_resume_draft'];
