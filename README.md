# Listenify website

Listenify is a music player for iPhone, iPad and Mac. This site uses React, TypeScript and Vite.

- Published site: https://dylans2010.github.io/listenify/
- Application and releases: https://github.com/dylans2010/Opentune

## Develop

```sh
npm ci
npm run dev
```

## Verify and build

```sh
npm run typecheck
npm run build
npx playwright install chromium
npm test
```

The browser tests serve the production build at `/listenify/`. To use an installed Google Chrome instead of Playwright's Chromium, set `LISTENIFY_CHROME=1` before running the tests.

The build writes the static site to `docs/` and generates `docs/purchase-code/index.html` (with `../assets/` paths) so the `/purchase-code/` route works on direct load and refresh. GitHub Pages serves upstream's `main:/docs`. Keep the relative Vite base, `public/.nojekyll`, and the committed `docs/` output in sync with the source. The verification workflow checks this contract without deploying.

## Routes

| Route | Content |
|---|---|
| `/` | Public product site: hero, features, icons, plans, privacy, download |
| `/purchase-code/` | Claim portal: sign in with Listenify, connect Patreon, claim one activation code |

On GitHub Pages the portal URL is `https://dylans2010.github.io/listenify/purchase-code/`.

> GitHub Pages is used only as the public entry and instructions page. A live
> authenticated claim flow with real payments must be approved for hosting on a
> commercial-capable origin (for example Vercel) before launch. No password,
> token or activation code is ever placed in a URL.

## Update a release

Edit the per-platform versions (`iosVersion` currently `2.0.3`, `macVersion` currently `2.0.2`), filenames or package formats as needed, reported sizes, and minimum platform requirements in `src/release.ts` (`src/assets.ts` re-exports those values for compatibility). Check the release's filenames and attachment responses on GitHub, then update the browser assertions that pin the expected download destinations. Confirm installation guidance, recreate `docs/` and run the checks above.

The landing page uses original record artwork built around the native Listenify mark. No native screenshots are included. The source PNG icons remain available at their existing paths. The site uses right-sized local WebP copies, and the landing page's dedicated social image is in `public/assets/`.

## Paid plans and purchase codes

- "Purchase Paid Plans" opens `https://www.patreon.com/c/buy_listenify/membership`.
- Plan names, prices and short descriptions come from the PaidKit migrations in
  the OpenTune repo (`PaidKit/supabase/migrations/`).
- The claim portal is in `src/components/PurchaseCode.tsx` with logic in
  `src/lib/` (`auth.ts` Auth0 PKCE sign-in, `fulfillment.ts` PaidKit API client,
  `config.ts` public config, `routes.ts`, and `mock.ts` for local preview only).
- Each code is tied to the signed-in account and plan, and redeems once. Plans
  can allow extra device codes (`pk_plans.metadata.fulfillment.max_keys`); the
  portal lists issued codes per device and lets the user claim the next code
  while the plan allows it. Replace works per unused code. Live data comes from
  the backend; the portal only displays it.

### Portal configuration

Copy `.env.example` to `.env.local` and fill the public values. Only client-safe
values belong here. Never put a service-role key, Patreon secret, `PK_KEY_PEPPER`,
signing key or webhook secret in the website.

| Variable | Meaning |
|---|---|
| `VITE_SUPABASE_URL` | ListenifyPro URL |
| `VITE_SUPABASE_ANON_KEY` | Publishable/anon key |
| `VITE_AUTH0_DOMAIN` | Auth0 tenant domain |
| `VITE_AUTH0_CLIENT_ID` | Auth0 single-page app client ID |
| `VITE_AUTH0_AUDIENCE` | Auth0 API audience used by the app |
| `VITE_AUTH0_REDIRECT_URI` | Exact portal URL registered in Auth0 callback URLs |

Without these values the portal shows a clear "not set up yet" state and does not
call any backend.

### Preview mode (local only)

```sh
VITE_FULFILLMENT_MOCK=1 npm run dev
```

Open `/purchase-code/` to see every portal state with mock data (eligible, issued,
redeemed, not linked, pending, declined, unknown tier, reauthorization, error,
independent grant). The mock module is dynamically imported only in dev mode with
this flag, and it is not present in a production build.

### Backend contract

The portal calls PaidKit Edge Functions `pk-fulfillment-status`,
`pk-fulfillment-claim` and `pk-fulfillment-replace`, plus the existing
`pk-patreon-link` with a web continuation. Those fulfillment endpoints and the
entitlement-model change are **not deployed yet**. The proposed backend patch,
decisions needed and rollout order are in `handoff/backend/README.md`.

### Deployment checks

1. `npm run build` must pass.
2. `docs/purchase-code/index.html` must reference `../assets/...`.
3. Test `/purchase-code/` directly and with refresh, on mobile and desktop.
4. Register the exact portal URL in Auth0 Allowed Callback URLs, Allowed Logout
   URLs and Allowed Web Origins.
5. Test sign-in, sign-out, account switch, OAuth cancel/deny, expired session,
   claim once, reload after claim (no raw key), replace confirmation and the
   already-redeemed state.

## Structure

- `index.html` — Vite entry
- `src/` — React components, portal logic, release metadata and styles
- `scripts/postbuild.mjs` — writes the static `/purchase-code/` page
- `public/assets/` — app icons (source PNGs and WebP copies), mark and social image
- `tests/` — Playwright end-to-end tests and static subpath server
- `handoff/backend/` — Phase 4.1 backend patch proposal (not deployed)
- `docs/` — built site, committed for GitHub Pages
