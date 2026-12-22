# Validation and release decision · 23 December 2026

This branch is for engineering validation. Hold distribution of health recommendations pending professional review. No production database migration, deployment or merge is part of these checks.

## Review path

Report → Smart scale accepts manual values, pasted text, compatible CSV, PDF (up to five pages), JPEG, WebP and PNG. Reports with known label/value lines, stacked labels, some table cells, selected Hindi and Kannada text and English OCR can be staged. Label and unit recognition drive parsing. Matching lines, dates, source and device details remain available for review. Correct transcription errors, supply missing dates and confirm before using values. Confidence describes parsing only. Measurements may come from user-entered device profiles. Users must verify their provenance.

Unlock an earlier encrypted copy using Compare with saved report after confirming another. Changes run from earlier to later. Device estimates require matching nonempty device labels and ratings are omitted. Names cannot verify device identity. Trends do not trigger automatic prescriptions. Today's eligible, screened height and weight can update the profile and optionally nutrition targets. The preview uses existing goal, meal preferences and exclusions, the training schedule, equipment, history and a separate daily recovery check. No check-in means no session recommendation. Red flags block the preview. Existing plans remain intact. The scale cannot measure readiness.

Food → Log → Database searches 7,793 USDA records. Optionally load the exact Anuvaad INDB workbook linked in the UI for 1,014 recipe records on that browser. Verify portion and food identity. The automated planner uses its smaller annotated catalogue for dietary constraints. Review [references](REFERENCES.md), [security and deletion](SECURITY.md) and [the original audit](AUDIT.md).

## Verification

- App and Cloudflare TypeScript, guest Vite build and 965 tests across 69 files passed locally with two test workers.
- 19 checks passed in Chromium at 360 × 844, using a guest build. Includes offline reload, text PDF, scanned PDF, PNG, JPEG with imperial units, confirmation, encrypted comparison and deletion, progress, preview, targets, reconnect, CSV, USDA and INDB. Run scripts/e2e/science.mjs with INDB set to the official local workbook and CHROMIUM_PATH pointing to Chromium.
- The earlier private build passed 46 browser checks and 34 local workerd checks including opt-in archive sync. Google and AI were simulated. D1 migration 0003 ran locally only. No live API or identity-provider assurance.
- [Initial CI](https://github.com/hirenmp10/aura-up/actions/runs/51150610111) passed Linux setup and reached second-browser workout verification. Its obsolete tab selector targeted Workouts. The follow-up targets History and still verifies the synced set group. See the latest branch Actions run for final status.
- Synthetic fixtures represent different layouts and devices. No physical device reports, manufacturer API, real phone-camera images, real clinical labels or exercise professional review. OCR confused lb and Ib in one synthetic JPEG. The scanner now retains that text at low confidence with mandatory review. Unrecognized rows, ranges, column order, mixed languages, ambiguous dates, glare and irregular layouts can require manual entry.

## Public and private boundaries

The proposed guest release uses a separate Pages project named aura-up-guest. The workflow checks for a name collision with the configured private project. The guest build is local-only, without cloud AI or account sync. Public visitors should use sample data on shared devices. The hostname and deployment require separate verification. The private release keeps Google authentication, invitations, owner checks and provider quotas. Never grant anonymous access to the private APIs.

Before public use, verify staging isolation and deletion on real devices, review nutritional exclusions and restrictions with qualified professionals, and complete the exercise media review. Normal app data remains readable in browser storage. Use a separate browser profile per person. The archive passphrase only protects encrypted copies. No percentage accuracy or medical safety guarantee follows from the tests.
