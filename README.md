# Listenify website

Listenify is a local music player for iPhone, iPad and Mac. This site uses React, TypeScript and Vite. [Published website](https://dylans2010.github.io/listenify/) · [App source and releases](https://github.com/dylans2010/Opentune)

## Develop and verify

```sh
npm ci
npm run dev
npm run build
npx playwright install chromium
npm test
```

The build writes `docs/` with relative asset paths and generates `docs/purchase-code/index.html` for direct navigation and refresh. The checked-in output follows the GitHub Pages `main:/docs` convention. The verification workflow rebuilds and checks the committed output.

Playwright tests the Pages subpath and starts a second Vite server for the development portal mock. Set `LISTENIFY_CHROME=1` to use an installed Google Chrome and `LISTENIFY_SCREENSHOTS` to an output directory to capture the website and portal at five viewport widths.

## Design and content

The shared CSS tokens define color, type, spacing, focus and controls. The landing page uses section components and local, right-sized image assets. The portal loads its own component and styles on demand.

Listenify’s native app icons are kept as source PNGs and served to the website as WebP. The Now Playing concept and searchable sample library use fictional track metadata and original cover artwork. The image generation prompts depict a basalt shoreline with silver-blue surf at dusk and a mountain ridge reflected in an alpine lake at blue hour. The responsive shoreline artwork lives at `public/assets/night-ferry.webp` and `public/assets/night-ferry-small.webp`. The ridge cover lives at `public/assets/after-the-ridge.webp`.

Platform links use the artifacts pinned by upstream. Verify filenames, sizes and minimum OS versions against the release before changing them. [iPhone and iPad release](https://github.com/dylans2010/Opentune/releases/tag/v2.0.3) · [Mac release](https://github.com/dylans2010/Opentune/releases/tag/v2.0.2)

The plans section reads `pk_plans` (including `max_devices`) and `pk_plan_features` through Supabase REST when configured. The bundled catalog comes from upstream and covers missing configuration or failed reads. PaidKit fulfillment independently determines purchase eligibility and code allowances. [PaidKit plan pricing](https://github.com/dylans2010/Opentune/blob/main/PaidKit/supabase/migrations/20261230030000_paidkit_patreon_plan_seed.sql)

## Purchase-code portal

Customers open their purchase confirmation link with a short-lived temporary key in the fragment. The portal also accepts an older query parameter form and scrubs both forms from the URL. It exchanges the key through `pk-fulfillment-claim` or `pk-fulfillment-replace`, with no Listenify sign-in or Authorization header. Keys and displayed codes remain in memory. An activation is single-use and binds to the account that first redeems it in the app.

GitHub Pages serves the public entry and instructions. Live exchanges require maintainer approval, the backend work described in the [backend handoff](handoff/backend/README.md), and an approved HTTPS origin. Copy `.env.example` to `.env.local` for local configuration. Only these public values belong in Vite environment variables.

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Public Supabase URL |
| `VITE_SUPABASE_ANON_KEY` | Publishable or anon key |
| `VITE_FULFILLMENT_ORIGIN` | Exact approved HTTPS origin, with no path or trailing slash. Leave unset for GitHub Pages. |

### Local portal preview

```sh
VITE_FULFILLMENT_MOCK=1 npm run dev
```

Open `/purchase-code/` for the mock issue and replacement flow. Add `?scenario=expired` or `?scenario=used` to preview link errors. The mock loads only from the development server and the production browser test checks the compiled output for mock markers.
