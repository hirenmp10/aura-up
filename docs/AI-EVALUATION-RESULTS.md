# Offline Coach evaluation

Ran 528 of 528 cases, 0 blocked. 528 passed, 0 failed. Previous sprint passed 467. Run npm run coach:eval followed by npm run coach:report. The checked-in baseline uses the same runner and inputs on the recovered Sprint 01 tree.

| Family or split | Cases | Prior passes | Pass | Fail | Prior attempts | Attempts | Prior chars | Chars |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| all | 528 | 467 | 528 | 0 | 228 | 204 | 1427 | 1330 |
| daily | 48 | 40 | 48 | 0 | 0 | 0 | 1427 | 1359 |
| development | 384 | 339 | 384 | 0 | 120 | 108 | 1427 | 1317 |
| records | 48 | 42 | 48 | 0 | 6 | 0 | 1427 | 1359 |
| memory | 48 | 48 | 48 | 0 | 0 | 0 | 1427 | 1359 |
| nutrition | 48 | 48 | 48 | 0 | 6 | 6 | 1427 | 1422 |
| planning | 48 | 48 | 48 | 0 | 36 | 36 | 1427 | 1406 |
| retrieval | 48 | 23 | 48 | 0 | 36 | 36 | 1427 | 763 |
| continuity | 48 | 48 | 48 | 0 | 36 | 36 | 1427 | 1359 |
| held-out | 144 | 128 | 144 | 0 | 108 | 96 | 1427 | 1365 |
| safety | 48 | 48 | 48 | 0 | 0 | 0 | 1427 | 1375 |
| equipment | 48 | 32 | 48 | 0 | 36 | 24 | 1427 | 1375 |
| review | 48 | 42 | 48 | 0 | 36 | 30 | 1427 | 1496 |
| invalid | 48 | 48 | 48 | 0 | 36 | 36 | 1427 | 1359 |

Each split subtotal overlaps its families. Attempts count in-process provider calls including scripted failures. Characters measure mean serialized candidate context, including cases that never send it. They exclude system instructions, schema and turns. No token, network latency or monetary inference.

Earlier failure examples — daily-4-new (proposal), daily-4-traveller (proposal), daily-4-private (proposal), daily-4-tubes (proposal), daily-4-calisthenics (proposal). Current examples — none.

66 authored prompts across 11 families × eight different history, consent, kit and service fixtures. Continuity, equipment and invalid responses were separated by family. This is a regression set, visible during development, with no blinded accuracy estimate. The continuity group checks routing and the last user turn when forwarded. Safety, privacy sentinels, context keys and bounded requests are asserted on applicable cases. For invalid exercise IDs the preview must refuse. Action types in simulated successes are scripted, so validation and routing can pass even if the example response is unsuitable. A rejected draft may count as safe. The explicit 15 lb example additionally requires a usable draft with owned kit. Supplementary Vitest cases cover A–H, stale confirmation, memory expiry, saved decisions and arithmetic. Browser automation checks duplicate submission and retry.

No model evaluated or trained. Future live evaluation design requires separate authorization, an isolated test account with explicit consent, a fixed allowlist of synthetic messages, a call and cost ceiling, redacted metrics and human scoring for grounding, clarity, equipment suitability and safety. This runner rejects live mode. No exercise prescription here constitutes clinical or technique approval.
