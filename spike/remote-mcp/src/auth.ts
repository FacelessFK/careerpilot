import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { betterAuth } from 'better-auth';
import { jwt } from 'better-auth/plugins';
import { oauthProvider } from '@better-auth/oauth-provider';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import Database from 'better-sqlite3';

export const PORT = Number(process.env.PORT ?? 8787);
export const BASE = (process.env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');
export const DATA_DIR = process.env.DATA_DIR ?? path.resolve('data');
export const MCP_URL = `${BASE}/mcp`;
export const ISSUER = `${BASE}/api/auth`;
export const SCOPES = ['profile:read', 'drafts:propose', 'offline_access'] as const;

mkdirSync(DATA_DIR, { recursive: true });
/** Secret comes from AUTH_SECRET or is generated once per data directory (mode 0600). No default secret exists. */
function loadSecret(): string {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 32) return process.env.AUTH_SECRET;
  const f = path.join(DATA_DIR, '.auth-secret');
  if (!existsSync(f)) {
    writeFileSync(f, randomBytes(32).toString('hex'), { mode: 0o600 });
    chmodSync(f, 0o600);
  }
  return readFileSync(f, 'utf8').trim();
}

/** Invite code that gates account creation. From SIGNUP_CODE or random per process start (printed at startup). */
export const SIGNUP_CODE = process.env.SIGNUP_CODE ?? randomBytes(6).toString('hex');
export const controlDb = new Database(path.join(DATA_DIR, 'control.db'));

export const auth = betterAuth({
  baseURL: BASE,
  secret: loadSecret(),
  trustedOrigins: [BASE],
  database: controlDb,
  emailAndPassword: { enabled: true, autoSignIn: true, minPasswordLength: 12 },
  disabledPaths: ['/token'],
  plugins: [
    jwt({ disableSettingJwtHeader: true }),
    cimd({ fetchClientMetadataResource }),
    oauthProvider({
      grantTypes: ['authorization_code', 'refresh_token'],
      loginPage: '/sign-in',
      consentPage: '/consent',
      scopes: [...SCOPES],
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      accessTokenExpiresIn: 600,
      clientRegistrationDefaultResources: [MCP_URL],
      clientRegistrationAllowedResources: [MCP_URL],
      resources: [{ identifier: MCP_URL, accessTokenTtl: 600, allowedScopes: ['profile:read', 'drafts:propose', 'offline_access'] }],
    }),
  ],
});
