# Public demo deploy — design

**Status:** approved in conversation, awaiting written-spec review
**Date:** 2026-12-01

## Goal

Put Gor Atlas on a public URL as a **demo**: a shareable preview of the design, the
evidence model and the five labelled demonstration records. It does not accept real
contributions. A real launch (database, saved submissions, moderator login, consent
storage) is a separate project with its own spec.

**Done means:** a Vercel production URL, built from `main`, where every page loads, the
map draws tiles, nothing in the interface implies data was saved when it was not, no
page is indexed by search engines, and `npm audit --omit=dev` reports no advisory except
the one accepted below.

## Decisions

| Question | Decision |
| --- | --- |
| Audience | Public demo |
| Host | Vercel |
| Map tiles | MapTiler free tier, key restricted to the Vercel domains |
| Contribute form | Full walkthrough, labelled as a demo on every step |
| `maplibre-gl` advisory | Deploy on 5.x now; the upgrade to 6.x is a follow-up (approach B) |
| Search indexing | Whole site `noindex` until the real launch |

## 1. Dependencies and map stack

### 1.1 Packages

- Raise `next` to `^15.5.29`. The patch clears the remote-code-execution, cache-poisoning
  and image-optimisation advisories, and also pulls in the fixed `postcss` and `sharp`.
  If `npm audit` still reports `next` after the bump, move to the lowest version it
  reports as fixed, staying on 15.x if one exists.
- `maplibre-gl` stays at `5.6.1` (see 1.5).

### 1.2 Tiles: MapTiler

`src/lib/mapStyles.ts` keeps the `BASE_LAYERS` shape. Only the URLs and attribution
change:

| Layer | Source | Notes |
| --- | --- | --- |
| `standard` | MapTiler Streets, raster | |
| `satellite` | MapTiler Satellite, raster | |
| `terrain` | MapTiler Outdoor, raster | |
| `archival` | Same URL as `standard` | Still a CSS filter, still labelled as not a historical source |

- The key is read from `process.env.NEXT_PUBLIC_MAPTILER_KEY` and appended as `?key=`.
  It ships to the browser by design, so its protection is the domain restriction set in
  MapTiler's dashboard, not secrecy.
- The exact map ids and URL templates are confirmed against MapTiler's current
  documentation during implementation, not assumed.
- **No key** (local dev, a fork, a misconfigured preview): no tile source is added. The
  globe renders its deep-cobalt body and the existing "base map tiles could not be
  loaded" notice appears on interactive maps. Markers, filters and the text directory
  keep working. No error is thrown.
- **Over quota or rejected key:** the same path, because tile failures already route to
  that notice.

### 1.3 Map label fonts

- Download the glyph ranges for **Open Sans Semibold** into
  `public/fonts/Open Sans Semibold/{range}.pbf` and point `glyphs` at
  `/fonts/{fontstack}/{range}.pbf`.
- The `text-font` stacks in `MapView.tsx` (two places) become `["Open Sans Semibold"]`
  only. A self-hosted set serves one stack; the `Arial Unicode MS Bold` fallback only
  worked because the demo server merged stacks.
- This removes `demotiles.maplibre.org`, the last third-party runtime dependency besides
  tiles.

### 1.4 Attribution

Each layer's `attribution` carries MapTiler's and OpenStreetMap's credits, as MapTiler's
terms require. The footer line naming OpenStreetMap stays.

### 1.5 Accepted risk: `maplibre-gl` 5.6.1

Advisory GHSA-jrc7-96c5-q579 is an XSS bypass in MapLibre's `DOM.sanitize()`. In this
app that code only ever handles attribution strings written in `mapStyles.ts`. No popup
uses `setHTML`, and no user-supplied text reaches MapLibre as HTML. The demo also accepts
no user content. The risk is accepted for the demo and recorded here. The upgrade to
`maplibre-gl` 6.x is the first follow-up and must land before the real launch.

### 1.6 Service worker

`public/sw.js` decides which requests are tiles with
`/tile|imagery|MapServer/i`, which does not match MapTiler's `/maps/...` raster URLs.

- Add `api.maptiler.com` to the tile matcher.
- Bump `VERSION` so old OpenStreetMap tile caches are dropped.
- Check MapTiler's terms on client-side caching during implementation. If caching beyond
  the browser's normal HTTP cache is not permitted, exclude MapTiler from the service
  worker's tile cache instead.

## 2. Demo labelling and the scope fix

### 2.1 Contribute walkthrough (`ContributionWizard.tsx`)

- A notice on every step: **"Demo — nothing you enter is sent or saved."**
- The request to `/api/submissions` still runs, so visitors see the real validation: the
  consent gate, required fields, the duplicate-within-5-km check and the exact-year flag.
- The final screen title changes from "Submission received" to wording that says the
  walkthrough is complete and nothing was saved. It shows no reference code. The
  `GA-…-PENDING` and `GA-…-OFFLINE` fallbacks are removed.
- The wizard still clears its local draft on completion.

### 2.2 Submissions API (`src/app/api/submissions/route.ts`)

- Stop generating `referenceCode`. A random code that refers to nothing is the one
  misleading output in the flow. When submissions are stored (real launch), the
  database issues the code.
- Response keeps `status: "pending"`, `flags` and `whatHappensNext`, and adds
  `saved: false` so the client cannot mistake it for a stored record.
- **Coordinate check:** remove `INDIA_BBOX`. Replace it with a validity check (`lng` in
  −180…180, `lat` in −90…90, both finite). The diaspora flag stays something the
  contributor declares; it is never required or inferred from location. This matches the
  worldwide scope set in commit `4f4c665`.
- The duplicate check is unchanged.

### 2.3 Diaspora checkbox

Label changes from "This is a diaspora settlement outside India" to "This is a diaspora
settlement".

### 2.4 Track a submission (`/contribute/status`)

Same demo notice, plus one sentence: tracking works on the demonstration codes shown on
this page, and will work for real submissions once they are stored.

### 2.5 Moderation dashboard

Unchanged. It already states it is unauthenticated, keeps decisions in the browser and is
`noindex`.

### 2.6 Search indexing

- `src/app/layout.tsx`: `robots` becomes `{ index: false, follow: false }` for the whole
  site.
- Add `src/app/robots.ts` returning `Disallow: /`, so crawlers that never fetch a page
  head are also told.
- Page-level `noindex` rules on demo Tandas, `/admin` and `/offline` stay, so they
  survive the later switch back to indexing.

## 3. Vercel setup and verification

### 3.1 Repository changes

- `package.json`: add `"engines": { "node": ">=20" }` so Vercel picks a supported Node.
- No `vercel.json`. Vercel detects Next.js; the only non-default setting is the root
  directory, which is set in the dashboard.

### 3.2 Steps for the repository owner (cannot be done from this session)

1. Create a MapTiler account and a key. Restrict it to the Vercel production domain and
   `*.vercel.app` preview domains for this project.
2. Import `github-slideshow` into Vercel. Set **Root Directory** to `gor-atlas`.
3. Add `NEXT_PUBLIC_MAPTILER_KEY` for the Production and Preview environments.
4. Production branch: `main`. The work lands on `claude/gor-atlas-platform-tveo8p`, which
   gets preview deployments, and reaches production through a pull request.

### 3.3 Verification

Run in this session before pushing:

- `npx tsc --noEmit` — clean.
- `npm run build` — clean, all routes built.
- `npm audit --omit=dev` — only GHSA-jrc7-96c5-q579 remains.
- Playwright smoke test against `next start`, with no MapTiler key (tile hosts are
  blocked from this sandbox):
  - every page route returns 200 with no console errors;
  - the map page shows the fallback notice and renders markers;
  - the contribute walkthrough shows the demo notice on each step and ends without a
    reference code;
  - a non-Indian, non-diaspora coordinate is accepted by `/api/submissions`;
  - `/robots.txt` disallows everything and the home page has `noindex`.

Run by the repository owner on the Vercel preview URL:

- Standard, satellite and terrain layers draw tiles on the globe.
- Map labels and cluster counts render (self-hosted fonts).

## Out of scope

- `maplibre-gl` 6.x upgrade (first follow-up).
- Database, stored submissions, authentication, consent storage (real-launch project).
- Self-hosted Indic web fonts (documented gap in `globals.css`).
- ESLint setup.
- Custom domain.
