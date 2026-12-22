# Architecture audit and implementation plan

Audited before editing on codex/science-upgrade, based on local d0da294. The last confirmed private deployment was d84f2bf. The base includes two local releases for connectivity and reports. This branch has no deployment authorization.

| Boundary | Existing behavior | Upgrade path |
|---|---|---|
| React, Zustand and Vite PWA | Owner-scoped localStorage, offline shell, camera assets cached on first use. Local data is plaintext. | Add a separate encrypted, opt-in report vault. Keep raw uploads transient. |
| Authentication | Google ID verification, invitation checks, D1 sessions and Pages middleware. Supabase supports a separate account mode. | Preserve routes and cookie checks. No new public health endpoint. |
| Coach | Shared safety screening, consent, output validation, limits and provider adapters. Local answers cover commands and failures. | Retrieve reviewed-source summaries by topic, keep medical restrictions independent, disallow model-issued identifiers. |
| Nutrition | Estimates, diet and allergy filters, saved menus, pantry generation, camera estimates. Source matching exists with an empty reference file. | Add a small traceable food subset, positive portion confirmation and explicit target preview. |
| Progress | Weight and circumferences, dated history, weekly plan adherence. No general scale importer. | Normalize strictly, separate estimates from direct readings, review conflicts, apply selected confirmed measurements through existing state. |
| Training | Modes, tube ratings, combined workouts, adaptive load, substitutions, timers, voice and rest already implemented. Demonstrations rely on text and a human review gate for video. | Keep that gate. Improve guided instruction and review before intensity changes. |
| Sync | Supabase controller retries pending records on reconnect and resolves conflicts. Cloudflare hosts auth and AI, not health record sync. | Reuse existing sync for supported confirmed fields. No unsolicited cloud copy of reports. |
| Deployment | Private release markers via deploy/hosted, build and sign-in checks. | No push, merge, deployment, provider provisioning or remote migration. |

Sequence: establish baseline and source registry, build ingestion and confirmation, wire approved fields to existing engines, add safety and privacy tests, then verify builds and document outstanding human review. Separate document accuracy from physiological accuracy. No claim of clinical validation.
