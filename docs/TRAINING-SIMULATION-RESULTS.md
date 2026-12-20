# Virtual training histories

Run npm run coach:simulate. Seed 427. 24 synthetic profiles over 10 weeks each.

| Measure | Count |
| --- | ---: |
| seed | 427 |
| users | 24 |
| weeks | 10 |
| generated | 720 |
| completed | 448 |
| partial | 115 |
| missed | 157 |
| rest | 960 |
| edited | 24 |
| deleted | 19 |
| recommendations | 1023 |
| invalid | 0 |
| Failed assertions | 0 |

Drafts by kind — {"reschedule":119,"overload":466,"volume":50,"swap":388}. Counts include repeated suggestions across weeks. Completed and partial are separate, before deletion. Missed means no synthetic log. Rest counts scheduled days off.

Eight profile templates vary venue, experience, mode and consent. The runner changes time, equipment, goal, schedule, preferences and sharing. Some histories include three weeks off or missing feedback. It checks movement eligibility, nonempty sessions, uniqueness, weekly count, minutes and sets after edits and deletions, draft reasons, two manageable ratings before increases, bounded rep increments and eligible swaps, unchanged plans and logs after suggestions and an offline follow-up, and identity and opt-out boundaries. Results cover generated plans and synthetic logs, without automatic acceptance. They cannot establish long-term progression safety, adherence, cross-device sync or physiological benefit. See evaluation/simulation.json for individual failures.
