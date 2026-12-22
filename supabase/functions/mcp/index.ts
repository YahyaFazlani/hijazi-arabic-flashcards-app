import 'jsr:@supabase/functions-js/edge-runtime.d.ts';

import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createClient } from '@supabase/supabase-js';
import { Hono } from 'hono';
import { tokenMatches } from './auth.ts';
import { createMcpServer } from './server.ts';
import { KilmaService } from './service.ts';
import { SupabaseImageStore } from './supabase_image_store.ts';
import { SupabaseKilmaRepository } from './supabase_repository.ts';
import { WordImages } from './word_images.ts';

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing env ${name}`);
  return value;
};

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
const ownerId = env('KILMA_OWNER_USER_ID');
const repo = new SupabaseKilmaRepository(db, ownerId);
const service = new KilmaService(repo);
const images = new WordImages(repo, new SupabaseImageStore(db, ownerId));

// Supabase routes /functions/v1/mcp/* here. ChatGPT connects to /functions/v1/mcp/<secret token>.
const app = new Hono().basePath('/mcp');

app.all('/:token', async (c) => {
  if (!tokenMatches(c.req.param('token'), Deno.env.get('MCP_SECRET_TOKEN'))) {
    return c.json({ error: 'Not found' }, 404);
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createMcpServer(service, images).connect(transport);
  return transport.handleRequest(c.req.raw);
});

app.all('*', (c) => c.json({ error: 'Not found' }, 404));

Deno.serve(app.fetch);
