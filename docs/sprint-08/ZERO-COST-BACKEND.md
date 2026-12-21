# Zero-cost backend for Aura-Up (Sprint 08)

Date: 2026-12-21. Both of your Supabase free slots are used by the two MarketQuest projects. Those projects are out of
scope: nothing here pauses, deletes, changes or reuses them.

## What Aura-Up needs from a backend (measured in the code)

| Dependency | Where | Size |
| --- | --- | --- |
| Postgres with row-level security keyed on `auth.uid()` | 16 migrations | 36 `auth.uid()`, 34 grants to `authenticated`, 15 `security definer` functions |
| Foreign keys to the sign-in user table (`auth.users`) | 7 of 16 migrations | 33 references, including deletion cascades |
| Email + password sign-in with confirmation, resend, reset, password change, sign-out | `src/auth/*` | 8 call sites through supabase-js |
| Table reads and RPCs over PostgREST | sync and AI limits | `from` ×3, 9 RPCs (`sync_apply`, `sync_cursor`, `ai_*`) |
| Two server functions with secrets (AI key never in the browser) | `coach`, `account` (Deno) | AI gateway, account deletion |
| Friends-only sign-up hook | migration 14 | 1 Postgres function, called by Auth |
| Local verification on the real stack | `npm run integration` | 11 stages, ~180 checks |

Anything that is not Postgres with JWT-keyed RLS and a PostgREST-compatible API means rewriting the data layer, the
sync engine and the integration suite. That dominates the effort column below.

## Options compared

Sources are the providers' own documentation, read on 2026-12-21; links are at the end. "Rewrite" estimates assume
one engineer (me) and include re-verification.

| | A. Supabase, separate org owned by a friend | B. Self-hosted Supabase | C. Neon + Neon Auth + Cloudflare Workers | D. Firebase | E. Appwrite Cloud | F. Cloudflare Workers + D1 | G. Nhost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Free tier | 2 active projects per person, counted across orgs where that person is Owner/Admin [1]. 500 MB DB, pauses after ~7 days without activity [2] | Supabase is free; a server with ≥4 GB RAM is not [3]. Oracle Always Free has 24 GB ARM but needs a card for identity checks, and idle accounts can be reclaimed [4] | 100 projects, 100 CU-hours/project/month, 1 GB storage, scales to zero but **never pauses** [5]. Auth free to 60,000 MAU [6]. Workers 100,000 requests/day [7] | Spark: no Cloud Functions (Blaze only, needs billing) [8] | 2 projects, paused after 7 days of no development activity, deleted after 90 days paused [9] | Workers 100k req/day; D1 500 MB per DB, 5 M rows read/day [7] | 1 project, paused after 1 week of inactivity [10] |
| Authentication | Same as today | Same as today | Managed Better Auth: email verification (code on the shared sender, link with custom SMTP), password reset [6] | Firebase Auth | Appwrite Auth | None built in; would need a library in a Worker | Nhost Auth |
| Database | Same Postgres | Same Postgres | Postgres; Data API is PostgREST-compatible with `auth.uid()` from the JWT [11] | Firestore (NoSQL) | Appwrite DB (document API) | SQLite, no RLS | Postgres behind Hasura GraphQL |
| 16 migrations | Unchanged | Unchanged | Rework 7 files: `auth.users` FKs → Neon Auth user table, `service_role`/`supabase_auth_admin` grants, hook → webhook | Rewrite | Rewrite | Rewrite (no plpgsql, no RLS) | Partial rewrite (permissions move to Hasura) |
| AI gateway | Unchanged | Unchanged | Port 2 Deno functions to Workers (small adapter); 10 ms CPU limit excludes network wait [7] | Needs Blaze for outbound AI calls [8] | 2 functions max [9] | Port to Workers | Port |
| Cross-device sync | Unchanged | Unchanged | Works over the Data API; RPCs keep their SQL | Rewrite | Rewrite | Rewrite | Rewrite (GraphQL) |
| Friends-only sign-up | Unchanged (hook) | Unchanged | Blocking `user.before_create` webhook to a Worker [12] | Blocking functions need Blaze | Function | Own code | Built-in email allowlist [13] |
| Effort | **0 code changes**; one-time setup by the friend | 0 code; server build-out | **~4–6 days**, plus a new integration harness (local Supabase stack no longer matches) | 2–4 weeks | 2–4 weeks | 3–4 weeks | 2–3 weeks |
| Maintenance | Supabase runs it; keep it active (normal use does) | You run a server: updates, backups, TLS, monitoring | Neon and Cloudflare run it | Google runs it | Appwrite runs it; pause and deletion risk | Cloudflare runs it | Nhost runs it; pause risk |
| Privacy / isolation | Same RLS. **The friend (Owner) can read all data**; disclose it | Same RLS; data on your server | Same RLS model after the port | Security rules, rewritten | Permissions, rewritten | All checks in application code | Hasura permissions, rewritten |
| 5–10 friends | Comfortably within limits | Oversized for the load | Comfortably within limits | Needs a card for the AI part | Pause/deletion risk if quiet for a week | Fits, after a rewrite | Pause risk |
| Verdict | **Recommended** | Not recommended (ops burden, card) | **Fallback** if no eligible friend | Rejected (AI needs Blaze) | Rejected (pauses, rewrite) | Rejected (full rewrite) | Rejected (pauses, rewrite) |

## Recommendation: A. Supabase in a separate free organization owned by a friend

Supabase's own billing FAQ describes this case. Inside an organization, only members with the **Owner or Admin** role
count toward the free-project limit. If an Owner or Admin has used up their quota, the organization can't launch a
free project. The FAQ's suggested fix is a separate Free organization, or changing that member's role [1].

So the free project is possible if:
- a trusted friend who has **not used their two free projects** creates a Free organization and the project;
- you are invited as a **Developer**, which does not count against your quota.

Nothing in the code changes. All 16 migrations, the AI gateway, sync, the friends-only hook and the 11-stage local
verification keep working as they are.

What the Developer role allows, from Supabase's access-control table [14]:

| You (Developer) can | Only the Owner/Admin can |
| --- | --- |
| Apply migrations (manage database data) | Create, delete, pause or restore the project |
| Read the publishable and service keys | Update Auth settings (site URL, redirects) |
| Create the sign-up hook | Update SMTP settings |
| Deploy and update edge functions | Create edge-function secrets (`AI_API_KEY`, limits) |

Consequences:
1. The friend does a **one-time setup of about 10 minutes in the Supabase dashboard**:
   - create the org and project;
   - invite you as Developer;
   - set the site URL and redirect;
   - enter the Brevo SMTP details;
   - add the AI secrets.

   They need no terminal. Credentials go from you to them through a password-manager share, never through chat. The
   friend could also create the Brevo sender and Groq key under their own accounts.
2. The deploy workflow must run with a **Developer** token. Today it also tries to change Auth settings and set
   secrets, and those calls would be refused. It needs a "verify only" mode for those two steps (prepared below, not
   yet built). Migrations, the hook and the functions deploy as before.
3. **Privacy.** The Owner can read every user's records in the dashboard. Pick someone the group trusts, ideally one
   of the beta friends. The Privacy screen should name who can access the server (a one-line text change).
4. **Pausing.** A free project pauses after a week with too little database activity. Supabase says "a few user
   requests to the database each day" is typically enough, and sends a warning email a week before [2]. A Developer
   can't resume a paused project; only the Owner can [14]. Daily use by 5–10 people should be enough. A scheduled
   GitHub Action making a few database reads a day would cover a quiet week.
5. Not allowed: you creating a second Supabase account to get more free projects (one person, one account), or
   touching the MarketQuest organization.

### If no eligible friend is available: C. Neon + Neon Auth + Cloudflare Workers

This is the only option that keeps Postgres, row-level security on `auth.uid()` and a PostgREST-compatible API
without anyone else's account. It doesn't pause [5]. The cost is a real port, roughly 4–6 working days:
- **7 migrations reworked:** user foreign keys and the role grants. Neon's `neon_auth` user table differs between its
  older and newer docs [11], so check it on a live project first.
- **Sign-in calls swapped** to Neon Auth's client (8 call sites).
- **`coach` and `account` moved to Cloudflare Workers.**
- **Friends-only check** becomes a blocking webhook served by a Worker [12].
- **Local verification:** the 11-stage suite would need a new harness, because the local Supabase stack no longer
  matches production.

Also unverified:
- whether Neon Auth's email-verification **link** works with Brevo, since its shared sender only sends codes [6];
- whether supabase-js's database client can be pointed at the Neon Data API.

## Implementation plan for A

| # | Who | Step | Changes anything hosted? |
| --- | --- | --- | --- |
| 1 | You | Pick the friend. They must have a free Supabase slot and be willing to own the server. | No |
| 2 | Friend | Sign in at supabase.com, create a **new Free organization** ("Aura-Up") and a project in it (region near the group), and invite your email as **Developer**. | Yes, in the friend's account |
| 3 | You | Accept the invitation and connect the Supabase connector at claude.ai. A new session then reads the project (ref, publishable key, whether migrations are applied) without changing anything. | No |
| 4 | Me | Add the deploy workflow's "Developer token" mode. Auth settings, SMTP and secrets are **read and checked**, not written; a missing value stops the run with the exact dashboard screen to fix. Add the Privacy line and an optional daily keep-alive read. Unit tests and a dry-run review before anything is pushed. | No |
| 5 | Friend | One-time dashboard entries: Authentication → URL configuration (site URL and redirect), Authentication → SMTP (Brevo), Edge Functions → Secrets (`AI_API_KEY` and the limits listed in HOSTING.md). | Yes, with your go-ahead |
| 6 | You | Cloudflare (Pages token), Brevo and Groq sign-ups; values into GitHub's `hosted` environment. Unchanged from `docs/sprint-07/ACTIVATION-PACK.md`. | No |
| 7 | Me | "create deploy branch": a dry run with your Developer token, read and reported. | No |
| 8 | You | Say "deploy": migrations 1–16, the hook, both functions and the app. | Yes |
| 9 | You | Say "live smoke": one Groq request; LIVE_VERIFIED or not. | Yes (free tier) |

Aura-Up is **not live** until steps 8 and 9 pass on the hosted URL.

## Available without any backend: the guest app

The deploy workflow now has a `guest` target (`[deploy guest]`, or "guest" in the Run workflow form). It publishes
the app to Cloudflare Pages built **without** a backend address, so it runs as a guest:
- no accounts, no AI Coach (the built-in offline coach still answers), and no sync;
- every device keeps its own data, which the person can export.

It needs only the Cloudflare token and account ID, and it never touches Supabase. The live AI test is refused with it.
It's a way to put the URL in friends' hands while the backend question is settled. A later normal deploy to the same
Pages project switches the same URL to the full app. Guest data then stays on each device and is not uploaded
automatically.

## Sources (read 2026-12-21)

1. Supabase, *About billing* and *Billing FAQ: How many free projects can I have?* — https://supabase.com/docs/guides/platform/billing-on-supabase, https://supabase.com/docs/guides/platform/billing-faq (read from the docs source in `supabase/supabase` on GitHub)
2. Supabase, *Project pausing* — https://supabase.com/docs/guides/platform/free-project-pausing
3. Supabase, *Self-hosting with Docker* (4 GB RAM minimum, 8 GB recommended) — https://supabase.com/docs/guides/self-hosting/docker
4. Oracle, *OCI Free Tier FAQ* — https://www.oracle.com/cloud/free/faq/
5. Neon, *Free plan limits* — https://neon.com/faqs/free-plan-limits-and-quotas, https://neon.com/docs/introduction/free-plan
6. Neon, *Auth overview*, *Email verification*, *Password reset* — https://neon.com/docs/auth/about, https://neon.com/docs/auth/guides/email-verification, https://neon.com/docs/auth/guides/password-reset
7. Cloudflare, *Workers limits* and *D1 limits* — https://developers.cloudflare.com/workers/platform/limits, https://developers.cloudflare.com/d1/platform/limits
8. Firebase, *Pricing plans* — https://firebase.google.com/pricing
9. Appwrite, *Free plan* and changelog 2026-02-20 / 2026-06-29 — https://appwrite.io/docs/advanced/billing/free, https://appwrite.io/changelog/entry/2026-02-20-1, https://appwrite.io/changelog/entry/2026-06-29
10. Nhost, *Pricing* — https://nhost.io/pricing
11. Neon, *Data API access control* and *pg_session_jwt* — https://neon.com/docs/data-api/access-control, https://neon.com/docs/extensions/pg_session_jwt
12. Neon, *Auth webhooks* (`user.before_create`) — https://neon.com/docs/auth/guides/webhooks
13. Nhost, *Restricting emails and domains* — https://docs.nhost.io/products/auth/restricting_emails_and_domains
14. Supabase, *Access control* (project permission table) — https://supabase.com/docs/guides/platform/access-control (read from the docs source in `supabase/supabase` on GitHub)

Facts in [1] and [14] were read from Supabase's own docs source on GitHub. The others come from search results that
quote the providers' pages; this environment cannot open most provider sites directly. Recheck them when signing up.
