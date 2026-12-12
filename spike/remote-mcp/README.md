# Spike 0: remote MCP + OAuth proof of concept

Throwaway proof of concept. Synthetic data only. Not part of the product and not wired into the workspaces.

Stack: Hono, `better-auth` with `@better-auth/oauth-provider` and `@better-auth/cimd` (OAuth 2.1 authorization server), official `@modelcontextprotocol/sdk` (Streamable HTTP), per-user SQLite files (`node:sqlite`) plus a control database (`better-sqlite3`).

## What it does

- `/mcp` is a Streamable HTTP MCP endpoint behind OAuth bearer tokens (audience = the MCP URL, scopes `profile:read`, `drafts:propose`).
- Tools: `get_synthetic_profile`, `list_resume_drafts`, `propose_resume_draft`. There is no approve, export, delete or submit tool and no scope that grants one.
- `/sign-in`, `/consent`, `/dashboard`: a minimal browser UI. The dashboard shows the profile, drafts (with who proposed them), approval (fresh password re-entry stands in for the planned passkey), and connected AI apps with a Revoke button.

## Run locally

```bash
cd spike/remote-mcp
npm install
npm run migrate      # creates ./data (set SIGNUP_CODE=something first to choose the invite code)
SIGNUP_CODE=test-invite npm start   # 127.0.0.1:8787, account creation needs the invite code
SIGNUP_CODE=test-invite npm test    # needs the server running; drives real Chromium + the official MCP client
```

Needs Node 24.15 or newer. The test imports Playwright from `/opt/node-tools` (the cloud environment's copy); on your machine run `npm i -D playwright` and change the one `createRequire` line at the top of `test/e2e.mjs` to a normal `import`.

## Hardening in the spike

No default secret (generated per data directory, mode 0600), invite code for account creation, loopback-only bind, rate limits, a cap on dynamic client registrations, same-origin checks on state-changing routes, CSP and other security headers. It is still a throwaway; do not expose it for longer than a test.

## Run against the real Claude.ai (needs a public HTTPS URL)

See `LINUX_GUIDE.md`.
