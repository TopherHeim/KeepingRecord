# KeepingRecord 

A web app for cataloging and tracking a vinyl record collection — with barcode scanning, automatic cover art and metadata lookup, AI-powered recommendations, and a native iOS app.

**Live site:** [https://keepingrecord.net/](https://keepingrecord.net/)

## Features

- **Collection & wishlist** — add records by hand or by scanning the barcode with your phone camera
- **Discogs import** — migrate your whole collection at once from Discogs' CSV export, with duplicates skipped and cover art backfilled automatically
- **Barcode scanning** — native `BarcodeDetector` API with a Quagga fallback; looks up releases on Discogs by UPC/EAN
- **Automatic metadata** — cover art, artist/title canonicalization, genre, and year filled in from Discogs and iTunes
- **Tracklists, ratings & reviews** — open a record to see its tracks, rate it in half stars with a short review, and read what other collectors thought
- **Spine colors** — each record's dominant spine color is extracted from its cover art and used throughout the UI
- **AI recommendations** — Gemini suggests new records based on what you already own
- **Stats** — charts breaking down your collection by genre, decade, and more
- **Showcase mode** — an animated turntable display that kicks in when the app sits idle
- **Friends** — search collectors by username, follow them, and compare collections head-to-head (records, genres, decades, and albums in common)
- **Shareable collection page** — a public read-only page at `/v/<username>` that anyone can view without an account (owners can toggle it off)
- **Shake to play** — shake your phone to get a random record from your collection
- **PWA + iOS app** — installable as a progressive web app, or built as a native iOS app via Capacitor

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind (utility classes) |
| Backend | Netlify Functions (serverless) |
| Database & auth | Supabase (Postgres) |
| External APIs | Discogs, iTunes Search, Google Gemini |
| Mobile | Capacitor (iOS) |

## Project structure

```
├── App.tsx                  # Navigation, page layout, and dialogs
├── components/              # UI components (TileView, BarcodeScanner, modals, …)
├── services/                # Client-side services (Discogs, Gemini, spine color, API base)
├── Hooks/                   # Session, shelves, record actions, scanning, and playback
├── netlify/functions/       # Serverless functions
│   ├── discogs-proxy.cjs    #   Discogs search (keeps the API token server-side)
│   ├── image-proxy.ts       #   CORS-safe image proxy for color extraction
│   ├── gemini.mts           #   AI metadata & recommendations
│   ├── delete-account.mts   #   Account deletion (needs the service-role key)
│   ├── save-review.mts      #   Saves reviews: language check, speed limit, bans (needs the service-role key)
│   ├── set-username.mts     #   Creates/renames profiles after a language check (needs the service-role key)
│   ├── artwork-worker.mts   #   Scheduled artwork and spine color lookups
│   └── keep-alive.mts       #   Scheduled daily ping so Supabase stays active
├── ios/                     # Capacitor iOS project
└── public/                  # Static assets & PWA manifest
```

## Local development

**Prerequisites:** Node 18+, the [Netlify CLI](https://docs.netlify.com/cli/get-started/) (`npm i -g netlify-cli`), and accounts/keys for Supabase, Discogs, and Gemini.

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `.env.local` in the project root:

   ```bash
   VITE_SUPABASE_URL=https://<your-project>.supabase.co
   VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
   VITE_DEFAULT_USER_ID=<uuid of the collection shown to logged-out visitors>
   ```

3. Run the dev server **through Netlify** so the serverless functions work:

   ```bash
   netlify dev
   ```

   This serves the app at `http://localhost:8888` (Vite runs underneath on port 3000). Running plain `npm run dev` will start the UI, but Discogs lookups, barcode scanning, and AI features will fail because the functions aren't running.

### Checking app changes

Use Node 22.13+ and install the locked dependencies with `npm ci`. The browser tests run Vite locally and simulate Supabase, Netlify, artwork providers, and camera input. They require no accounts or API keys.

```bash
npm run typecheck
npm run build
node --experimental-strip-types --test tests/artwork.test.mjs
npx playwright install chromium
npm run test:app
```

The Playwright suite runs each scenario at desktop and touch phone sizes. Set `PLAYWRIGHT_CHANNEL=msedge` to use an installed copy of Edge. Set `APP_TEST_BUILD=1` to test a separate optimized build with the same fixtures. The suite blocks service workers. Check camera permissions, motion sensors and offline behavior on a real device before release.

## Deploying to Netlify

1. Push this repository to GitHub (or GitLab/Bitbucket).
2. In Netlify: **Add new site → Import an existing project**, and pick the repo. Build settings are read automatically from `netlify.toml` (build command `npm run build`, publish directory `dist`, functions in `netlify/functions`).
3. Under **Site configuration → Environment variables**, add:

   | Variable | Used by | Purpose |
   |---|---|---|
   | `VITE_SUPABASE_URL` | frontend + keep-alive + artwork-worker | Supabase project URL |
   | `VITE_SUPABASE_ANON_KEY` | frontend + keep-alive | Supabase anon (public) key |
   | `VITE_DEFAULT_USER_ID` | frontend | Collection shown to logged-out visitors |
   | `DISCOGS_TOKEN` | discogs-proxy, artwork-worker | Discogs personal access token |
   | `GEMINI_API_KEY` | gemini | Google Gemini API key |
   | `SUPABASE_SERVICE_ROLE_KEY` | delete-account, save-review, set-username, artwork-worker | Supabase service-role key (server-side only — never expose it with a `VITE_` prefix) |

4. Deploy. The `keep-alive` scheduled function starts running daily once the site is published — check **Logs → Functions** to confirm.

## Supabase setup

The app expects eight tables: `albums`, `vault_users`, `follows`, `reviews`, `review_reports`, `review_bans`, `review_attempts`, and `keep_alive`.

```sql
create table public.albums (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist text not null,
  genre text,
  year text,
  spine_color text,
  status text default 'collection',   -- 'collection' | 'wishlist'
  added_at timestamptz default now(),
  user_id uuid references public.vault_users(id),
  cover_url text
);

create table public.vault_users (
  id uuid primary key,                -- matches the Supabase Auth user id
  username text unique not null,
  avatar_icon text,
  created_at timestamptz default now(),
  is_public boolean not null default true,        -- share-link gate
  pref_showcase boolean not null default true,    -- settings toggles
  pref_shake boolean not null default false,
  pref_opening_tab text not null default 'TILES',
  pref_idle_delay integer not null default 60     -- seconds before showcase mode
);

-- usernames must be unique case-insensitively (the share page matches with ilike)
create unique index vault_users_username_lower_key
  on public.vault_users (lower(username));

create table public.follows (
  follower_id uuid not null references public.vault_users(id) on delete cascade,
  followee_id uuid not null references public.vault_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.vault_users(id) on delete cascade,
  album_key text not null,            -- normalized "artist|title" (services/albumKey.ts)
  rating numeric(2,1) not null check (rating between 0.5 and 5 and rating * 2 = trunc(rating * 2)),
  body text check (char_length(body) <= 500),
  hidden boolean not null default false,  -- set when 3 people report it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, album_key)
);

create table public.review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  reporter_id uuid not null references public.vault_users(id) on delete cascade,
  reason text not null check (reason in ('hateful', 'spam', 'other')),
  created_at timestamptz not null default now(),
  unique (review_id, reporter_id)
);

-- Server-only: RLS on, no policies, no grants (the functions use the service role)
create table public.review_bans (
  user_id uuid primary key references public.vault_users(id) on delete cascade,
  banned_until timestamptz,           -- null = for good
  reason text,
  times_banned int not null default 1,
  created_at timestamptz not null default now()
);

create table public.review_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.vault_users(id) on delete cascade,
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);
create index review_attempts_user_time_idx on public.review_attempts (user_id, created_at desc);

create table public.keep_alive (
  id integer primary key default 1,
  last_ping timestamptz default now()
);
```

`reviews` needs RLS policies letting anyone select rows where `not hidden` (authors also see their own hidden rows) and users delete only their own. Users get no insert or update grant: reviews are written by the `save-review` function with the service-role key, which runs the language filter in `services/languageFilter.ts`, the speed limit (10 saves per 10 minutes) and the ban check first.

`vault_users` is written the same way for usernames: sign-up and renames go through the `set-username` function. Users keep update access to every column except `username` and `is_sample` (`grant update (avatar_icon, is_public, pref_showcase, pref_shake, pref_opening_tab, pref_idle_delay)`), and have no insert grant.

`review_reports` needs RLS policies letting users insert a report as themselves (never against their own review) and select only their own reports. An `after insert` trigger sets `reviews.hidden` once three different people have reported a review. To review reports, query `review_reports` in the Supabase dashboard; to restore a review, set `hidden = false`.

**Bans.** Three rejected reviews within an hour ban the author from reviewing for 1 day, then 7 days, then for good (a permanent ban also hides everything they posted). A second review hidden by reports does the same. `ban_from_reviews(user_id, reason)` does the banning and is callable only by the service role. To ban someone by hand: `select public.ban_from_reviews('<user id>', 'reason')` repeated, or `insert into review_bans (user_id, banned_until, reason) values ('<user id>', null, 'reason')` for a permanent ban plus `update reviews set hidden = true where user_id = '<user id>'`. To lift one: `delete from review_bans where user_id = '<user id>'`.

`follows` needs RLS policies so users can only select, insert, and delete rows where `auth.uid() = follower_id`.

`keep_alive` needs RLS policies allowing the `anon` role to select/insert/update the single `id = 1` row, since the scheduled function writes with the anon key.

### Friends directory and comparisons

After creating the tables, apply [the Friends migration](supabase/migrations/20261214000100_friend_summaries.sql) to the target Supabase project. It adds an album owner index and the `friend_summaries` function. The function runs with the caller's existing row-level permissions and excludes wishlist entries. No service key is needed in the app.

The directory loads up to 24 collectors per page. Before the migration is installed, cards show “Compare to see stats” and Compare loads only the chosen shelf. Reload the app after migration to enable server-side summaries. Verify a collector with an empty shelf, a wishlist entry, and a shared album against a second account.

### Background artwork

Apply [the artwork migration](supabase/migrations/20261214000200_artwork.sql) to the target database as part of the release. It queues incomplete albums already on file. Deploy the matching Netlify worker with the server-side variables above. Scheduled runs start only on a published deploy. A preview sharing a migrated database needs a running worker to process new jobs. Without the migration, the browser keeps doing the legacy backfill while the app is open.

Every minute the worker checks for work. It starts up to 16 lookups per run across all collections, spaces them a second apart, and pauses on provider throttling. Each scheduled invocation can consume compute even when idle. An uncached 500-album import takes at least 32 batches. Clients check only for changes to pending artwork every 30 seconds while visible.

- Matching uses a Discogs release ID when supplied by the CSV, otherwise artist and title. Existing cover URLs are used only for their own color lookup. The shared cache holds URLs, colors and missing metadata for five hours. It does not store image files.
- Failed matches retry after 2, 10 and 60 minutes, then show as unavailable. An abandoned lease expires after 90 seconds. A manual cover or color takes precedence.
- Check **Logs → Functions → artwork-worker** and confirm that an imported album moves from `pending` to `ready` after closing the browser. Only the service role can claim and finish jobs.
- On Node 22.15 or later, run `node --experimental-strip-types --test tests/artwork.test.mjs` to check provider selection, image processing and rate limiting without network requests.

## iOS app (Capacitor)

```bash
npm run build
npx cap sync ios
npx cap open ios   # opens Xcode — build & run from there
```

The native app calls the deployed Netlify functions directly (see `services/apiBase.ts`). If you fork this project, point `API_BASE` at your own Netlify site URL or set `VITE_API_BASE` when building.

## Future ideas

- "Do I own this?" scan mode for crate digging at record stores
- Cover-photo identification (for pre-barcode pressings) via Gemini vision
- Collection value tracking from Discogs marketplace data
- Pressing details & condition grading
- Shelf view rendering records as colored spines
- Play history and listening stats
- Improve stats page to avoid overlap
- Add additional settings and customization
