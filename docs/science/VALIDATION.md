# Validation and release decision · 23 December 2026

Engineering beta. The approved release opens registration on the existing site to verified Google accounts. No clinical validation or professional endorsement. Do not use this beta for diagnosis, treatment or personalized medical decisions.

## Review path

Report → Smart scale accepts manual values, pasted text, compatible CSV, PDF (up to five pages), JPEG, WebP and PNG. Reports with known label/value lines, stacked labels, some table cells, selected Hindi and Kannada text and English OCR can be staged. Label and unit recognition drive parsing. Matching lines, dates, source and device details remain available for review. Correct transcription errors, supply missing dates and confirm before using values. Confidence describes parsing only. Measurements may come from user-entered device profiles. Users must verify their provenance.

Unlock an earlier encrypted copy using Compare with saved report after confirming another. Changes run from earlier to later. Device estimates require matching nonempty device labels and ratings are omitted. Names cannot verify device identity. Trends do not trigger automatic prescriptions. Today's eligible, screened height and weight can update the profile and optionally nutrition targets. The preview uses existing goal, meal preferences and exclusions, the training schedule, equipment, history and a separate daily recovery check. No check-in means no session recommendation. Red flags block the preview. Existing plans remain intact. The scale cannot measure readiness.

Food → Log → Database searches 7,793 USDA records. Optionally load the exact Anuvaad INDB workbook linked in the UI for 1,014 recipe records on that browser. Verify portion and food identity. The automated planner uses its smaller annotated catalogue for dietary constraints. Review [references](REFERENCES.md), [security and deletion](SECURITY.md) and [the original audit](AUDIT.md).

## Verification

- App and Cloudflare TypeScript, guest Vite build and 970 tests across 69 files passed locally with two test workers.
- 19 checks passed in Chromium at 360 × 844, using a guest build. Includes offline reload, text PDF, scanned PDF, PNG, JPEG with imperial units, confirmation, encrypted comparison and deletion, progress, preview, targets, reconnect, CSV, USDA and INDB. Run scripts/e2e/science.mjs with INDB set to the official local workbook and CHROMIUM_PATH pointing to Chromium.
- The earlier private build passed 46 browser checks and 34 local workerd checks including opt-in archive sync. Google and AI were simulated. D1 migration 0003 ran locally only. No live API or identity-provider assurance.
- [Initial CI](https://github.com/hirenmp10/aura-up/actions/runs/51150610111) passed Linux setup and reached second-browser workout verification. Its obsolete tab selector targeted Workouts. The follow-up targets History and still verifies the synced set group. See the latest branch Actions run for final status.
- Synthetic fixtures represent different layouts and devices. No physical device reports, manufacturer API, real phone-camera images, real clinical labels or exercise professional review. OCR confused lb and Ib in one synthetic JPEG. The scanner now retains that text at low confidence with mandatory review. Unrecognized rows, ranges, column order, mixed languages, ambiguous dates, glare and irregular layouts can require manual entry.

## Public and private boundaries

A separate, unused guest release uses a separate Pages project named aura-up-guest. The workflow checks for a name collision with the configured private project. The guest build is local-only, without cloud AI or account sync. Public visitors should use sample data on shared devices. The hostname and deployment require separate verification. The authenticated release keeps Google authentication, owner checks and provider quotas. Never grant anonymous access to the private APIs.

Before any medical use, verify staging isolation and deletion on real devices, review nutritional exclusions and restrictions with qualified professionals, and complete the exercise media review. Normal app data remains readable in browser storage. Use a separate browser profile per person. The archive passphrase only protects encrypted copies. No percentage accuracy or medical safety guarantee follows from the tests.


## Google registration release

The existing workflow target named private means authenticated Pages plus Functions. Only a deployment commit with both the authenticated deployment marker and the separate public Google marker opens registration. A later authenticated deploy without the public marker reverts to invitations. The stored invitation list stays intact for this purpose. Existing Google account identifiers and local keys are unchanged. The owner list remains private. An owner needs a Gmail or matching Google Workspace address. Personal signing-in uses a verified Google identity, with storage keyed by subject. The only extra production table is the encrypted archive in D1 migration 0003. Preview addresses remain locked.

The open release caps the common AI pool at 40 requests per UTC day, each account at 10 per UTC day and five per minute. Smaller configured caps, monthly budgets, consent and the owner switch apply. These limits cannot prevent someone using multiple Google accounts to exhaust the shared pool. Monitor provider usage, failed sign-ins, D1 usage and abuse. Do not publish credentials or user data in logs.

The release gate checks HTTP 401, no-store, the public registration text on the main domain, protected scripts and the signed-out API. Substituted identity and provider fixtures cannot establish successful real Google login, production AI model quality or device camera accuracy. [Google's basic identity exception](https://support.google.com/cloud/answer/15549945) applies only to basic sign-in scopes. Managed-account restrictions can still apply.

## Additional checks

- Mobile and desktop responsive suite passed 104 combinations. Workout player passed 12 checks. Report ranges passed 19 checks. Training, manual meal capture, cooking and yoga passed 42 checks with a simulated camera and software WebGL. GPU-less Chromium initially failed to start the food scanner. A separate camera check confirmed the missing WebGL context and the suite passed after loading Chromium's SwiftShader runtime.
- The production dependency audit flagged the original Excel reader dependency. Pinned fflate 0.8.3, refreshed its license, retested INDB, and recorded zero known production advisories on rerun. Workflow lint and the hosted bundle scan passed. The scan checks specific secret patterns only.
- [Second CI](https://github.com/hirenmp10/aura-up/actions/runs/51151865110) passed both setup jobs and the real workout sync test. The no-provider test expected a retired offline label. Coach now distinguishes an online device with no provider, the check sends a message and requires a local reply, and the provider simulation test expects the current connected label.
- For open registration run the friends-site browser suite with PUBLIC_GOOGLE_SIGNIN=true. Run it without that setting for invitation-only mode. Test credentials, two browsers and provider simulations do not use production accounts. The initial open-registration run matched the old profile wording in one assertion. The replacement checks the Google sign-in notice.

Open-registration browser run passed 47/47 checks with simulated Google and AI. Remote CI and deployment status are recorded in GitHub Actions.
