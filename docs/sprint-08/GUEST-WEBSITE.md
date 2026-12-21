# Guest website on Cloudflare Pages: dry run

Status: **prepared and checked locally. Nothing is deployed.** No Cloudflare account was used and nothing was uploaded.

## What the guest website is

The guest website is the normal Aura-Up app built **without any backend settings**. It is served as static files from Cloudflare Pages at `https://<project>.pages.dev`, with `aura-up` as the default project name.

| Works | How |
|---|---|
| Open on a phone browser; install to the Home Screen | PWA manifest plus service worker. Android/Chrome shows **Install Aura-Up** in Profile; iPhone shows the Share → Add to Home Screen steps |
| Workout tracking, nutrition, water, progress | Saved in the browser's storage on that device |
| Offline use after the first visit | The service worker serves the app shell; a slow network falls back to the cached app after 4 s |
| Coach | Built-in rules on the device. Nothing is sent to an AI service |
| Backup and restore | Profile → Guest mode: **Download backup** saves a `.json` file, and **Restore from backup** brings it back. The welcome screen also has **Restore from a backup**, so a new phone can restore before onboarding |

| Does not work in guest mode | Why |
|---|---|
| Accounts, sign-in, sync between devices | No backend (the Supabase path is kept for later) |
| Live AI coaching | No AI gateway yet. See [WORKER-AI-GATEWAY.md](WORKER-AI-GATEWAY.md) |
| Progress photos in backups | Photos are large and stay on the device. The backup says so |

## What users are told

Profile shows a **Guest mode** card, and the dry run checks its wording. It tells users that:

- records are saved only in this browser, on this device, and nothing syncs;
- clearing site data, clearing browsing data or storage, or using a private window removes the records, and uninstalling can too;
- iPhone/iPad Safari can delete a site's data after 7 days of no use, and adding Aura-Up to the Home Screen avoids that;
- the Coach uses built-in rules and nothing is sent to an AI service;
- another phone starts empty, and records move by backup and restore.

Users are also protected in three ways:

- **Backup reminder on Home.** It appears once there are 3 or more records and no backup, or the last backup is more than 14 days old. "Later" hides it for a week.
- **Storage-full warning.** If the browser refuses to save (storage full or blocked), a red banner says changes will be lost and offers **Download a backup now**. Before this sprint that failure was silent.
- **Ask the browser to keep my data.** This requests persistent storage, so the browser won't clear Aura-Up when the device is low on space.

Restore checks the file before changing anything:

- it must be an Aura-Up backup;
- each record type must have the right shape;
- the file must be at most 25 MB;
- older backup versions are upgraded;
- unknown fields are dropped.

Restore then shows the counts and asks before replacing this device's data.

## Security headers (`public/_headers`)

Cloudflare Pages applies `dist/_headers` to every static response. It sets:

- a Content-Security-Policy. Scripts may come only from the site itself; `wasm-unsafe-eval` is allowed for the pose model. Images may come from the site, `data:`/`blob:` and `images.unsplash.com`. Connections may go only to the site and `*.supabase.co`, which stays unused in guest mode. Framing is denied;
- `nosniff`, `X-Frame-Options: DENY`, a strict referrer policy, a permissions policy (camera only for the site itself), COOP and HSTS;
- one-year immutable caching for hashed `/assets/*` files, and `no-cache` for `/sw.js`, so a new version is picked up.

`public/assets/404.html` makes a missing old asset return a real 404 instead of the app page. This matters after an update.

A future clip host or AI gateway on another origin must be added to the CSP.

## The dry run that was done

`scripts/e2e/guest-site.mjs` builds the guest app and serves `dist/` with a local server that copies Pages' rules:

- `_headers` matching, order, joining and `!` removal;
- the closest `404.html`;
- the single-page-app fallback.

It then uses the site on an emulated Pixel 7 with the service worker on. **16/16 checks passed**:

| Check | Result |
|---|---|
| Security headers on pages; asset caching; `sw.js` not cached; deep link `/progress` opens; missing asset gives 404; `_headers` not served | pass |
| Guest onboarding; all 8 screens with **no CSP violation** and no page error | pass. The first run found a CSP gap: Vite inlines one small font as `data:`, so `font-src` now allows `data:` |
| The local Coach answers with a workout card; a water entry is saved | pass |
| Offline: reload and a deep link open; data intact | pass |
| The Guest mode card explains the limits; a backup downloads and holds the records | pass |
| Reset app, then **Restore from a backup** on the welcome screen brings the records back | pass |
| A failed save shows the warning with a backup button | pass |

Limits of this check:

- Chromium only; WebKit/Safari isn't installed here.
- `images.unsplash.com` is blocked by this sandbox's network, so photos fell back to placeholders. The CSP allowed them, and no violation was reported.
- The form-check camera (MediaPipe) was not opened.
- Cloudflare's own default headers and CDN can't be copied locally.

Build size against Pages' free limits:

- 83 files, 23 MB; the largest file is 15 MB (the pose model's wasm).
- Pages allows 20,000 files and 25 MiB per file. The deploy workflow now checks both, and checks that `_headers` is present, before any upload.

## What a real guest deploy does (not run)

`.github/workflows/deploy-hosted.yml` runs on a push to `deploy/hosted`. The workflow isn't on `main`, so GitHub's "Run workflow" form isn't offered; the newest commit message chooses what the run does:

- `[dry-run guest]`: a rehearsal of the guest target. It writes nothing.
- `[deploy guest]`: the real guest deploy.
- neither: a dry run of everything, which needs the Supabase settings.

Steps for the guest target:

1. Checks the Cloudflare secrets are present. No Supabase settings are needed.
2. Runs the unit tests.
3. Builds with empty `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`.
4. Scans the bundle for secrets.
5. Checks the Pages limits and `_headers`.
6. **Checks Cloudflare, read-only** (`scripts/hosted/cloudflare-check.mjs`, in dry runs too):
   - the token is active and not about to expire;
   - it can read Cloudflare Pages in the given account;
   - whether the project exists, its real address, and that its production branch is `main`.
7. Only in a real deploy: creates the Pages project if it is missing, then uploads `dist/`.
8. Only in a real deploy: checks that the live URL serves the app, a deep link opens and the security headers arrive. It uses the address Cloudflare actually assigned, which has a suffix if `aura-up.pages.dev` was taken.

A dry run can prove the token reads Pages. It can't prove the token may *write* without writing. The token's **Edit** permission is therefore first exercised by the real deploy.

## What is needed from you (only when you approve a deploy)

1. **Cloudflare sign-in.** Create a free account at dash.cloudflare.com if you don't have one. No card is needed for Pages.
2. **Two private values, entered by you in GitHub, never in chat:**
   - Go to GitHub → repository **Settings → Environments → `hosted` → Environment secrets**. If `hosted` isn't listed, choose **New environment** and name it `hosted`.
   - Add `CLOUDFLARE_ACCOUNT_ID`, from the Cloudflare account home.
   - Add `CLOUDFLARE_API_TOKEN`: My Profile → API Tokens → Create Custom Token, with permission **Account · Cloudflare Pages · Edit** and limited to your account.
3. **Approval** to run the deploy workflow with target `guest`. The site would then be at `https://aura-up.pages.dev`, or another name if `aura-up` is taken.

No MarketQuest project, Supabase project or paid resource is involved.
