import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { auth, BASE, ISSUER, MCP_URL, PORT, controlDb, SCOPES, SIGNUP_CODE } from './auth.js';
import { handleMcp } from './mcp.js';
import { consentPage, dashboardPage, signInPage } from './pages.js';
import { approveDraft, getProfile, listDrafts } from './store.js';

export const app = new Hono();
const resource = oauthProviderResourceClient(auth).getActions();
const RESOURCE_META = `${BASE}/.well-known/oauth-protected-resource/mcp`;

// Security headers for every response.
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'same-origin');
  c.header('X-Frame-Options', 'DENY');
  c.header('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
});

// Minimal fixed-window rate limiter (spike). Key = client address as seen by the tunnel, else 'local'.
const hits = new Map<string, { n: number; reset: number }>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  return ++h.n > max;
}
const who = (c: { req: { header: (n: string) => string | undefined } }) => c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
const LIMITS: Array<[string, string, number, number]> = [
  ['POST', '/api/auth/sign-up/email', 5, 600_000],
  ['POST', '/api/auth/sign-in/email', 30, 600_000],
  ['POST', '/api/auth/oauth2/register', 20, 600_000],
  ['POST', '/api/auth/oauth2/token', 120, 600_000],
  ['POST', '/mcp', 600, 60_000],
  ['POST', '/api/drafts', 30, 600_000],
];
app.use('*', async (c, next) => {
  const p = new URL(c.req.url).pathname;
  for (const [m, prefix, max, win] of LIMITS) {
    if (c.req.method === m && p.startsWith(prefix) && limited(`${m} ${prefix} ${who(c)}`, max, win)) return c.json({ error: 'rate limited' }, 429);
  }
  await next();
});

// State-changing dashboard routes: same-origin only (CSRF defence in depth on top of SameSite cookies).
app.use('/api/drafts/*', async (c, next) => {
  if (c.req.method !== 'GET') { const o = c.req.header('origin'); if (o && o !== BASE) return c.json({ error: 'bad origin' }, 403); }
  await next();
});
app.use('/api/connections/*', async (c, next) => {
  const o = c.req.header('origin'); if (o && o !== BASE) return c.json({ error: 'bad origin' }, 403);
  await next();
});

// Account creation needs the invite code printed at startup. Dynamic client registration is capped.
app.post('/api/auth/sign-up/email', async (c, next) => {
  const body = (await c.req.raw.clone().json().catch(() => ({}))) as { inviteCode?: string };
  if (body.inviteCode !== SIGNUP_CODE) return c.json({ message: 'invite code required' }, 403);
  await next();
});
app.post('/api/auth/oauth2/register', async (c, next) => {
  const n = (controlDb.prepare('SELECT count(*) AS n FROM oauthClient').get() as { n: number }).n;
  if (n >= 200) return c.json({ error: 'registration_limit' }, 429);
  await next();
});

app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
app.get('/.well-known/oauth-authorization-server/api/auth', (c) => oauthProviderAuthServerMetadata(auth)(c.req.raw));
app.get('/.well-known/oauth-authorization-server', (c) => oauthProviderAuthServerMetadata(auth)(c.req.raw));
app.get('/.well-known/oauth-protected-resource/mcp', (c) =>
  c.json({ resource: MCP_URL, authorization_servers: [ISSUER], scopes_supported: ['profile:read', 'drafts:propose'], bearer_methods_supported: ['header'] }),
);
app.get('/.well-known/oauth-protected-resource', (c) =>
  c.json({ resource: MCP_URL, authorization_servers: [ISSUER], scopes_supported: ['profile:read', 'drafts:propose'], bearer_methods_supported: ['header'] }),
);

const challenge = (extra = '') =>
  new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'content-type': 'application/json', 'WWW-Authenticate': `Bearer resource_metadata="${RESOURCE_META}", scope="profile:read drafts:propose"${extra}` },
  });

/** Bearer-token gate for /mcp. Validates signature, issuer, audience, expiry, then checks the grant still exists. */
app.all('/mcp', async (c) => {
  const header = c.req.header('authorization');
  if (!header?.startsWith('Bearer ')) return challenge();
  let payload: Record<string, unknown>;
  try {
    payload = (await resource.verifyAccessTokenRequest(c.req.raw, {
      verifyOptions: { audience: MCP_URL, issuer: ISSUER },
      jwksUrl: `${ISSUER}/jwks`,
    })) as Record<string, unknown>;
  } catch (e) {
    if (process.env.DEBUG) console.error('token verify failed:', e);
    return challenge(', error="invalid_token"');
  }
  const userId = String(payload.sub ?? '');
  const clientId = String(payload.azp ?? payload.client_id ?? '');
  if (!userId || !clientId) return challenge(', error="invalid_token"');
  // Immediate revocation: the user's consent for this client must still exist.
  const grant = controlDb.prepare('SELECT 1 FROM oauthConsent WHERE userId = ? AND clientId = ?').get(userId, clientId);
  if (!grant) return challenge(', error="invalid_token", error_description="grant revoked"');
  const scopes = String(payload.scope ?? '').split(' ').filter((s) => (SCOPES as readonly string[]).includes(s));
  return handleMcp(c.req.raw, { userId, clientId, scopes });
});

// Dashboard API: cookie sessions only. A bearer token never creates a session here.
async function sessionUser(headers: Headers) {
  const s = await auth.api.getSession({ headers });
  return s?.user ?? null;
}
app.get('/api/me', async (c) => {
  const u = await sessionUser(c.req.raw.headers);
  if (!u) return c.json({ error: 'unauthenticated' }, 401);
  return c.json({ id: u.id, email: u.email, profile: getProfile(u.id) });
});
app.get('/api/drafts', async (c) => {
  const u = await sessionUser(c.req.raw.headers);
  if (!u) return c.json({ error: 'unauthenticated' }, 401);
  return c.json(listDrafts(u.id));
});
app.post('/api/drafts/:id/approve', async (c) => {
  const u = await sessionUser(c.req.raw.headers);
  if (!u) return c.json({ error: 'unauthenticated' }, 401);
  const { password } = (await c.req.json().catch(() => ({}))) as { password?: string };
  // Step-up: fresh credential check (spike stand-in for the passkey assertion planned for 3.5).
  try {
    await auth.api.signInEmail({ body: { email: u.email, password: String(password ?? '') } });
  } catch {
    return c.json({ error: 'fresh authentication failed' }, 403);
  }
  const mine = listDrafts(u.id).find((d) => d.id === c.req.param('id'));
  if (!mine || !approveDraft(u.id, mine.id)) return c.json({ error: 'not found' }, 404);
  return c.json({ ok: true });
});

// Revoke = delete the grant AND every token issued under it (library delete-consent alone leaves refresh tokens valid).
app.post('/api/connections/:consentId/revoke', async (c) => {
  const u = await sessionUser(c.req.raw.headers);
  if (!u) return c.json({ error: 'unauthenticated' }, 401);
  const grant = controlDb.prepare('SELECT id, clientId FROM oauthConsent WHERE id = ? AND userId = ?').get(c.req.param('consentId'), u.id) as { id: string; clientId: string } | undefined;
  if (!grant) return c.json({ error: 'not found' }, 404);
  controlDb.transaction(() => {
    controlDb.prepare('DELETE FROM oauthRefreshToken WHERE userId = ? AND clientId = ?').run(u.id, grant.clientId);
    controlDb.prepare('DELETE FROM oauthAccessToken WHERE userId = ? AND clientId = ?').run(u.id, grant.clientId);
    controlDb.prepare('DELETE FROM oauthConsent WHERE id = ?').run(grant.id);
  })();
  return c.json({ ok: true });
});

app.get('/sign-in', (c) => c.html(signInPage()));
app.get('/consent', (c) => c.html(consentPage()));
app.get('/dashboard', (c) => c.html(dashboardPage()));
app.get('/', (c) => c.redirect('/dashboard'));

if (process.env.SPIKE_NO_LISTEN !== '1') {
  serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, () => {
    console.log(`spike listening on 127.0.0.1:${PORT}, public address ${BASE}`);
    console.log(`MCP URL: ${MCP_URL}`);
    console.log(`INVITE CODE for account creation: ${SIGNUP_CODE}`);
  });
}
