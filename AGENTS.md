# AGENTS.md — Listenify website

This repository owns only the public website and the `/purchase-code/` claim
portal. It does not own the app, PaidKit backend, Supabase, or the native
Management app.

## Ownership

- **This repo (`listenify`)**: public site, claim portal UI, Auth0 PKCE web
  sign-in, public config, build output in `docs/` for GitHub Pages.
- **OpenTune / Listenify repo**: PaidKit schema, Edge Functions, Auth0
  verification, activation keys and Patreon integration. Treat it as read-only
  unless the task expressly allows changes there.
- **ListenifyPro Supabase (`hgsnppteyotryzcslzvt`)**: live backend. Never deploy,
  migrate, rotate secrets or touch customer data without explicit approval.
- **Patreon**: payment provider. Do not create clients/webhooks, change tiers or
  prices, or rotate credentials.

## Portal rules

- Route is `/purchase-code/`; static output is `docs/purchase-code/index.html`
  with `../assets/` paths (see `scripts/postbuild.mjs`).
- Sign-in uses Auth0 Authorization Code + PKCE through the public SPA client.
  Only public config values belong in `.env` / Vite env.
- Never put a service-role key, Patreon secret, `PK_KEY_PEPPER`, signing key or
  webhook secret in this repo, build, links or logs.
- Activation codes stay in React memory only. Never write them to storage,
  cookies, URLs, analytics or logs. Clear on sign-out, account switch, tab hide.
- Codes are per account, per plan, one redemption each. Extra device codes come
  from the plan allowance returned by the backend (`max_keys`, `remaining_claims`,
  `keys`). Do not invent allowances in the UI; replace takes a `key_id` of an
  unused code only.
- Server is the authority for eligibility and issuance. The UI only shows server
  state; never fake success or show demo codes in production.
- Preview mock mode is dev-only: gated by `import.meta.env.DEV` and
  `VITE_FULFILLMENT_MOCK=1`, dynamically imported so it is absent from production.
- Backend contract lives in `handoff/backend/README.md`; keep the website client
  (`src/lib/fulfillment.ts`) and that document in sync.

## Checks

```sh
npm run build        # tsc + vite build + postbuild portal page
VITE_FULFILLMENT_MOCK=1 npm run dev   # manual state walk-through
```

Confirm production output does not contain mock data strings after a build.

## Hosting policy

GitHub Pages is a static public entry only. Do not ship an authenticated paid
claim flow through GitHub Pages without confirming hosting terms and developer
approval for a commercial-capable origin. Do not invent hostnames or buy domains.
