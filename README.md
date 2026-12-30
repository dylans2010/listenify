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
- The Paid Plans section reads enabled paid plans straight from the PaidKit
  database (`public.pk_plans` and `public.pk_plan_features` / `public.pk_features`)
  over the Supabase REST API with the public anon key. It uses `name`,
  `short_description`, `metadata.pricing.monthly_usd_cents` and the plan's
  features. These tables have public read access by RLS. If the Supabase env
  values are missing or the request fails, the section shows a bundled copy of
  the current plans in `src/components/Plans.tsx`.
- The claim portal is in `src/components/PurchaseCode.tsx` with logic in
  `src/lib/` (`fulfillment.ts` PaidKit API client, `config.ts` public config,
  `routes.ts`, and `mock.ts` for local preview only).
- The portal does not use Auth0 or a Listenify sign-in. After a Patreon
  purchase, the buyer gets a link with a short-lived temporary key
  (`/purchase-code/#temp_key=...`). The portal removes the key from the URL,
  sends it to `pk-fulfillment-claim`, and shows the activation code together
  with the Redeem Code steps. The temporary key is kept in memory only.
- Each code is tied to the purchased plan and redeems once. The first account
  that redeems the code in the app owns that activation. Plans can allow extra
  device codes (`pk_plans.metadata.fulfillment.max_keys`); the portal lets the
  user claim the next code while the plan allows it. Replace works per unused
  code. Live data comes from the backend; the portal only displays it.

### Portal configuration

Copy `.env.example` to `.env.local` and fill the public values. Only client-safe
values belong here. Never put a service-role key, Patreon secret, `PK_KEY_PEPPER`,
signing key or webhook secret in the website.

| Variable | Meaning |
|---|---|
| `VITE_SUPABASE_URL` | ListenifyPro URL |
| `VITE_SUPABASE_ANON_KEY` | Publishable/anon key |

Without these values the portal shows a clear "not set up yet" state and does not
call any backend.

### Preview mode (local only)

```sh
VITE_FULFILLMENT_MOCK=1 npm run dev
```

Open `/purchase-code/` to see the mock activation code and the Redeem Code
steps with mock data. The mock module is dynamically imported only in dev mode
with this flag, and it is not present in a production build.

### Backend contract

The portal calls PaidKit Edge Functions `pk-fulfillment-claim` and
`pk-fulfillment-replace` with the temporary key in the request body (no
Auth0 bearer token). Those fulfillment endpoints and the temporary-key issuer
are **not deployed yet**. The proposed backend patch, decisions needed and
rollout order are in `handoff/backend/README.md`.

### Deployment checks

1. `npm run build` must pass.
2. `docs/purchase-code/index.html` must reference `../assets/...`.
3. Test `/purchase-code/` directly and with refresh, on mobile and desktop.
4. Test a purchase return link with `#temp_key=...`: the key is removed from
   the URL, one code is shown with the Redeem Code steps, and reload does not
   show the code again.
5. Test claim another device, replace confirmation, expired or used temp key,
   and no temporary key state.

## Structure

- `index.html` — Vite entry
- `src/` — React components, portal logic, release metadata and styles
- `scripts/postbuild.mjs` — writes the static `/purchase-code/` page
- `public/assets/` — app icons (source PNGs and WebP copies), mark and social image
- `tests/` — Playwright end-to-end tests and static subpath server
- `handoff/backend/` — Phase 4.1 backend patch proposal (not deployed)
- `docs/` — built site, committed for GitHub Pages
