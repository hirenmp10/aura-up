# Aura-Up science upgrade · private beta review
See [the follow-up validation report](VALIDATION.md) for the latest scope and results. The notes below are historical.

Initial checkpoint, 22 December 2026 · local branch codex/science-upgrade · parent d0da294

**Decision — hold this upgrade for review.** No authorization has been assumed for publishing source, changing hosted data or deploying. This branch includes the preceding local connectivity and progress changes. The results below describe local development builds.

## Using the changes

1. Open Report → Import a scale report or record measurements → Smart scale. Load an English PDF, JPEG, PNG or WebP, paste text or fill in measurements. Review all original lines, units, dates and blanks. Enter omitted values only if known.
2. Confirm and preview. Save an optional encrypted copy with a unique passphrase. Unlocking returns to review. Reports can be kept without applying anything. Clear the current report when finished.
3. Apply weight or waist to history. For eligible profiles, today's confirmed height and weight can update inputs for future personalized sessions. Existing weight or waist on the same day is replaced. Current target changes require the separate checkbox. Regenerate a menu explicitly when ready. No saved menu or completed workout is rewritten.
4. Open Coach for related research links. Use Food → Log → Scan meal to review recognized foods and portions. Any valid edit to the estimated list invalidates confirmation. The exercise guide can highlight start, movement or finish alongside the existing session controls.

## Evidence from this workspace

| Check | Result and boundary |
|---|---|
| TypeScript app and Cloudflare | Passed with the project compilers |
| Vite production build | Guest and Cloudflare builds ran locally. Guest output about 39 MB on disk including local OCR and PDF assets. No release dry run. |
| Browser report suite | 12 checks passed. Chromium 138 with 360 × 844 viewport, real service worker, offline reload, text PDF, PNG, scanned PDF, review gate, encrypted save/open/delete, progress, targets and reconnect. Same synthetic English layout with three numeric fields. |
| Guided player | 12/12 local browser checks passed |
| Training, meal capture, cook and yoga | 42/42 local browser checks passed with simulated camera |
| Private-site browser suite | 43/43 passed after building with the Cloudflare setting. Local Google and AI substitutes. Includes authentication, consent, owner controls, account isolation, reconnect and edited photo portions. |
| Cloudflare runtime | 28/28 workerd checks passed against local D1 and simulated external services |
| Core suite | 957/957 passed across 68 test files. A concurrent run had one media review test time out at five seconds. The complete rerun with two workers passed with the same timeout. Includes existing sync tests with test doubles and new report, provenance, safety, citation, calculation and vault tests. |

Reproduce with Node 24, npm ci, npx tsc --noEmit -p ., npx tsc -p cloudflare, npx vitest run --maxWorkers=2, node scripts/cloudflare/runtime-check.mjs and npx vite build. Set CHROMIUM_PATH for local Chromium. Run node scripts/e2e/science.mjs against the guest build. Run player.mjs, sprint11.mjs and friends-site.mjs from scripts/e2e in sequence with their normal build steps. Do not reuse a guest build for the private suite.

The first Chromium PDF run exposed a missing toHex implementation. The PDF.js compatibility build passed. The first private test reused guest output and stopped at its account banner. The correct build passed. The first food tests assumed an empty catalogue of matched records and now check the two reference rows and all remaining unverified items. Suites ran at different points during development. The final targeted browser rerun covers the report changes.

## Outstanding items at the initial checkpoint

1. Review with a qualified clinician, dietitian and exercise professional. Restriction screens are conservative product rules. Under 18, over 78 and declared conditions pause automated menu generation and Coach guidance beyond food logging. The importer additionally requires age 19 or above for current profile changes. Other existing pathways, including cooking, workout selection and manual target edits, need a full contraindication and allergy audit. Existing training constraints still apply. No diagnosis or clinical clearance is available.
2. Expand the two-row food reference subset after permission and preparation checks. Validate real device layouts, partial text layers, Indian languages, date formats and handling of large or malformed files. The parser accepts a limited English vocabulary and may miss columns, icons and embedded image rows. The confidence levels are heuristics. No live manufacturer integration, new professional exercise videos, model training or clinical validation took place.
3. Independently review storage and deletion. Test consented cloud sync, session expiry and offline cache isolation on shared devices. Cloudflare private accounts still keep ordinary health records locally. Test low-memory Android and iOS Safari, camera lighting, interrupted transfers, actual Google login, live AI answers, Windows CI, Linux CI, Supabase migrations and real reconnect with two devices.
4. Review code and dependencies, source licences, clinical wording and unresolved findings. After explicit authorization, run remote CI and an isolated private rehearsal. Obtain separate approval before release. No live provider, production data or user health reports were used in these checks.

See AUDIT.md for the pre-edit architecture and plan, SECURITY.md for the versioned local migration and manufacturer design, and REFERENCES.md for source scope and the evaluation protocol.
