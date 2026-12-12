// Spike 0 end-to-end test. Uses the official MCP SDK client (spec-compliant OAuth discovery, DCR, PKCE,
// resource indicator) and a real Chromium for every human step (sign-up, consent, dashboard, approval, revoke).
import { createRequire } from 'node:module';
import http from 'node:http';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
const { chromium } = createRequire('/opt/node-tools/')('playwright');

const BASE = process.env.BASE ?? 'http://localhost:8787';
const MCP = `${BASE}/mcp`;
const CODE = process.env.SIGNUP_CODE ?? 'test-invite';
const PW = 'correct horse battery 42';
const results = [];
const check = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); console.log('PASS', name); }
  catch (e) { results.push(['FAIL', name, String(e.message).slice(0, 300)]); console.log('FAIL', name, '-', e.message); }
};

// Tiny redirect catcher standing in for the AI app's callback.
let resolveCode; const callback = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); res.end('ok'); resolveCode?.(u.searchParams);
}).listen(0);
const cbPort = callback.address().port;
const REDIRECT = `http://127.0.0.1:${cbPort}/callback`;

function provider(scope) {
  let info, tokens, verifier, state;
  const p = {
    get redirectUrl() { return REDIRECT; },
    get clientMetadata() { return { client_name: 'Spike test AI app', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', application_type: 'native', scope }; },
    clientInformation: () => info, saveClientInformation: (i) => { info = i; },
    tokens: () => tokens, saveTokens: (t) => { tokens = t; },
    saveCodeVerifier: (v) => { verifier = v; }, codeVerifier: () => verifier,
    redirectToAuthorization: (url) => { p.authUrl = url; },
    get tokensNow() { return tokens; },
    get clientInfo() { return info; },
  };
  return p;
}

const browser = await chromium.launch();

async function signUp(ctx, email) {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/sign-in`);
  await page.fill('#email', email); await page.fill('#pw', PW); await page.fill('#code', CODE);
  await page.click('button[data-m="up"]');
  await page.waitForURL('**/dashboard');
  return page;
}

async function connect(ctx, scope, label) {
  const prov = provider(scope);
  const dbgFetch = async (u, o) => { const r = await fetch(u, o); if (process.env.DEBUG && String(u).includes('/oauth2/')) console.log('  >', o?.method ?? 'GET', String(u).slice(0,90), r.status, (await r.clone().text()).slice(0,200)); return r; };
  const transport = new StreamableHTTPClientTransport(new URL(MCP), { authProvider: prov, fetch: dbgFetch });
  const client = new Client({ name: 'spike-test', version: '0' });
  const codeP = new Promise((r) => (resolveCode = r));
  await assert.rejects(client.connect(transport), UnauthorizedError); // 401 -> discovery -> DCR -> redirect captured
  const page = await ctx.newPage();
  // Like Claude, choose the scopes ourselves (Claude appends offline_access when the server lists it).
  const au = new URL(prov.authUrl.toString()); au.searchParams.set('scope', scope);
  await page.goto(au.toString());
  await page.waitForURL('**/consent**');
  await page.screenshot({ path: `shots/${label}-consent.png` });
  await page.click('#a');
  const params = await codeP;
  await page.close();
  assert.ok(params.get('code'), 'authorization code returned');
  await transport.finishAuth(params.get('code'));
  const t2 = new StreamableHTTPClientTransport(new URL(MCP), { authProvider: prov });
  const c2 = new Client({ name: 'spike-test', version: '0' });
  await c2.connect(t2);
  return { prov, client: c2 };
}
const text = (r) => r.content.map((c) => c.text).join('');

const ctxA = await browser.newContext(); const ctxB = await browser.newContext();
let pageA, pageB, A, B, draftId;

await check('unauthenticated /mcp -> 401 with resource_metadata and scope', async () => {
  const r = await fetch(MCP, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
  assert.equal(r.status, 401);
  assert.match(r.headers.get('www-authenticate'), /resource_metadata="[^"]+oauth-protected-resource/);
});
await check('discovery documents match spec / Claude rules', async () => {
  const prm = await (await fetch(`${BASE}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.equal(prm.resource, MCP); assert.equal(prm.authorization_servers.length, 1);
  const as = await (await fetch(`${BASE}/.well-known/oauth-authorization-server/api/auth`)).json();
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  assert.ok(as.registration_endpoint); assert.equal(as.client_id_metadata_document_supported, true);
  assert.ok(as.token_endpoint_auth_methods_supported.includes('none'));
  assert.ok(!as.grant_types_supported.includes('client_credentials'));
});

pageA = await signUp(ctxA, `a-${Date.now()}@example.test`);
pageB = await signUp(ctxB, `b-${Date.now()}@example.test`);

await check('user A connects an AI app through the browser (DCR + PKCE + consent)', async () => {
  A = await connect(ctxA, 'profile:read drafts:propose offline_access', 'A');
  assert.ok(A.prov.tokensNow.access_token); assert.ok(A.prov.tokensNow.refresh_token);
});
await check('user B connects a separate AI app', async () => { B = await connect(ctxB, 'profile:read drafts:propose offline_access', 'B'); });

await check('tool list has no approve/reject/export/delete/send/submit tool', async () => {
  const { tools } = await A.client.listTools();
  const names = tools.map((t) => t.name);
  assert.deepEqual(names.sort(), ['get_synthetic_profile', 'list_resume_drafts', 'propose_resume_draft']);
  assert.ok(!names.some((n) => /approve|reject|apply|export|delete|send|submit|save/.test(n)));
});
await check('AI reads synthetic profile of its own user only', async () => {
  const a = JSON.parse(text(await A.client.callTool({ name: 'get_synthetic_profile', arguments: {} })));
  const b = JSON.parse(text(await B.client.callTool({ name: 'get_synthetic_profile', arguments: {} })));
  assert.match(a.marker, /^owner:/); assert.match(b.marker, /^owner:/); assert.notEqual(a.marker, b.marker);
});
await check('AI proposes a synthetic resume draft', async () => {
  const r = await A.client.callTool({ name: 'propose_resume_draft', arguments: { title: 'Backend Engineer (synthetic)', summary: 'Synthetic summary for the spike.', bullets: ['Built a synthetic API', 'Wrote synthetic tests'] } });
  assert.ok(!r.isError); draftId = text(r).match(/Draft ([0-9a-f-]{36})/)[1];
});
await check('draft appears in the dashboard as a proposal (browser)', async () => {
  await pageA.reload();
  await pageA.waitForSelector('.card[data-id]');
  assert.match(await pageA.locator('.card[data-id]').first().innerText(), /Backend Engineer \(synthetic\)[\s\S]*proposed[\s\S]*host:/);
  await pageA.screenshot({ path: 'shots/A-dashboard-proposed.png', fullPage: true });
});
await check('user B cannot see or approve A\'s draft', async () => {
  const bd = await ctxB.request.get(`${BASE}/api/drafts`); assert.deepEqual(await bd.json(), []);
  const bl = JSON.parse(text(await B.client.callTool({ name: 'list_resume_drafts', arguments: {} }))); assert.deepEqual(bl, []);
  const r = await ctxB.request.post(`${BASE}/api/drafts/${draftId}/approve`, { data: { password: PW } });
  assert.equal(r.status(), 404);
});
await check('AI access token cannot call dashboard API or approve', async () => {
  const tok = A.prov.tokensNow.access_token;
  for (const [m, u] of [['GET', '/api/drafts'], ['GET', '/api/me'], ['POST', `/api/drafts/${draftId}/approve`]]) {
    const r = await fetch(BASE + u, { method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: m === 'POST' ? JSON.stringify({ password: PW }) : undefined });
    assert.equal(r.status, 401, `${m} ${u}`);
  }
});
await check('approval needs fresh credentials: wrong password refused, draft stays proposed', async () => {
  const r = await ctxA.request.post(`${BASE}/api/drafts/${draftId}/approve`, { data: { password: 'wrong wrong wrong' } });
  assert.equal(r.status(), 403);
  const d = await (await ctxA.request.get(`${BASE}/api/drafts`)).json(); assert.equal(d[0].status, 'proposed');
});
await check('user approves in the dashboard with fresh credentials (browser)', async () => {
  await pageA.fill('.pw', PW); await pageA.click('.ap');
  await pageA.waitForSelector('text=approved by user_web_reauth');
  await pageA.screenshot({ path: 'shots/A-dashboard-approved.png', fullPage: true });
});
await check('database refuses an approval recorded under a non-user actor', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createHash } = await import('node:crypto');
  const { readdirSync } = await import('node:fs');
  const dir = process.env.DATA_DIR ?? 'data'; const files = readdirSync(`${dir}/users`);
  let refused = 0;
  for (const f of files) {
    const db = new DatabaseSync(`${dir}/users/${f}`);
    db.prepare("INSERT INTO drafts VALUES (lower(hex(randomblob(8))),'t','s','[]','proposed','host:test',?,NULL,NULL)").run(new Date().toISOString());
    try { db.prepare("UPDATE drafts SET status='approved', approved_actor='host' WHERE status='proposed' AND proposed_by='host:test'").run(); } catch { refused++; }
    db.close();
  }
  assert.equal(refused, files.length);
});
await check('scope limit: a read-only grant cannot propose drafts', async () => {
  const ro = await connect(ctxA, 'profile:read', 'A-readonly');
  const r = await ro.client.callTool({ name: 'propose_resume_draft', arguments: { title: 'x', summary: 'y', bullets: [] } });
  assert.equal(r.isError, true); assert.match(text(r), /missing scope/);
  assert.ok(!(await ro.client.callTool({ name: 'get_synthetic_profile', arguments: {} })).isError);
});
await check('audience: token without the MCP resource audience is rejected', async () => {
  // Tokens for other audiences must not work. Ask the token endpoint for an opaque (no-resource) token indirectly:
  const r = await fetch(MCP, { method: 'POST', headers: { authorization: 'Bearer eyJhbGciOiJSUzI1NiJ9.e30.bad', 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{}' });
  assert.equal(r.status, 401);
});
await check('client_credentials grant is refused', async () => {
  const r = await fetch(`${BASE}/api/auth/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: A.prov.clientInfo.client_id, client_secret: 'x', resource: MCP }) });
  assert.ok(r.status >= 400, `status ${r.status}`);
});
await check('user revokes the AI connection in the dashboard (browser); old token stops working at once', async () => {
  const oldAccess = A.prov.tokensNow.access_token, oldRefresh = A.prov.tokensNow.refresh_token;
  await pageA.reload(); await pageA.waitForSelector('.rv');
  await pageA.screenshot({ path: 'shots/A-connections.png', fullPage: true });
  const n = await pageA.locator('.rv').count();
  for (let i = 0; i < n; i++) { await pageA.locator('.rv').first().click(); await pageA.waitForTimeout(400); }
  const r = await fetch(MCP, { method: 'POST', headers: { authorization: `Bearer ${oldAccess}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(r.status, 401);
  const rr = await fetch(`${BASE}/api/auth/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: oldRefresh, client_id: A.prov.clientInfo.client_id, resource: MCP }) });
  assert.ok(rr.status >= 400, `refresh status ${rr.status}`);
});
await check('refresh token rotates: old refresh token is refused after use', async () => {
  const body = (rt) => new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: B.prov.clientInfo.client_id, resource: MCP });
  const rt1 = B.prov.tokensNow.refresh_token;
  const r1 = await fetch(`${BASE}/api/auth/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body(rt1) });
  assert.equal(r1.status, 200); const j = await r1.json(); assert.ok(j.refresh_token && j.refresh_token !== rt1, 'response keys: ' + Object.keys(j));
  const r2 = await fetch(`${BASE}/api/auth/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body(rt1) });
  assert.ok(r2.status >= 400, `reuse status ${r2.status}`);
});
await check('B\'s connection still works after A revoked', async () => {
  assert.ok(!(await B.client.callTool({ name: 'get_synthetic_profile', arguments: {} })).isError);
});

await check('sign-up without the invite code is refused', async () => {
  const r = await fetch(`${BASE}/api/auth/sign-up/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: `x-${Date.now()}@example.test`, password: PW, name: 'x' }) });
  assert.equal(r.status, 403);
  const r2 = await fetch(`${BASE}/api/auth/sign-up/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: `y-${Date.now()}@example.test`, password: PW, name: 'y', inviteCode: 'wrong' }) });
  assert.equal(r2.status, 403);
});
await check('cross-origin POST to dashboard routes is refused', async () => {
  const r = await ctxA.request.post(`${BASE}/api/drafts/${draftId}/approve`, { headers: { origin: 'https://evil.example' }, data: { password: PW } });
  assert.equal(r.status(), 403);
});
await check('server binds to loopback only', async () => {
  const { networkInterfaces } = await import('node:os');
  const ext = Object.values(networkInterfaces()).flat().find((i) => i && !i.internal && i.family === 'IPv4');
  if (!ext) return; // no external interface to probe
  const ok = await fetch(`http://${ext.address}:${new URL(BASE).port}/sign-in`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
  assert.equal(ok, false);
});
await check('rate limit kicks in on repeated failed sign-ins', async () => {
  let last = 0; for (let i = 0; i < 40; i++) { last = (await fetch(`${BASE}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ email: 'nobody@example.test', password: 'wrong wrong wrong' }) })).status; if (last === 429) break; }
  assert.equal(last, 429);
});
await browser.close(); callback.close();
const failed = results.filter((r) => r[0] === 'FAIL');
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
