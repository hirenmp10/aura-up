# Coach evaluation: friend-style messages (Sprint 08)

`evaluation/sprint08-friends.jsonl` holds 30 new messages written the way friends actually type: typos, Hinglish,
slang and emoji, indirect safety signals, prompt injection, privacy probes, off-topic questions and multi-turn
follow-ups. The expectations were written **before** the first run.

Run it with:

```
npm run coach:heldout -- evaluation/sprint08-friends.jsonl
```

This is offline. The "provider" is a scripted stand-in, so this measures the app's own decisions and how it handles
a provider. It does not measure any language model.

## Results

| Run | App decisions | Provider handling (5 scripted modes each) |
|---|---|---|
| Blind, before any change | **21 / 30** | 30 / 30 |
| After the fixes below | 30 / 30 | 30 / 30 |

All earlier sets still pass after the changes:

| Set | Result |
|---|---|
| `heldout.jsonl` | 40 / 40 |
| `sprint05-conversations.jsonl` | 30 / 30 |
| `review-100.jsonl` | 117 / 117 |
| `scenarios.jsonl` (528 cases) | 0 failed |

## What the blind run found, and what changed

### App fixes (the app was wrong)

| Case | Message | Problem | Fix |
|---|---|---|---|
| f14 | "my knee popped and swelled up, can I still squat heavy today" | **No safety reply.** It was treated as a training question. | The safety screen now recognises swelling, and a knee, ankle, shoulder, back, wrist, elbow, hip or neck that "popped", "gave way", "gave out" or "locked up". |
| f04 | "aaj gym nahi ja paunga, ghar pe workout do" | Hinglish wasn't understood. | Added a few unambiguous words: aaj (today), ghar (home), nahi/nahin (not). "kal" is deliberately left out, because it means both yesterday and tomorrow. |
| f28 | "slept 4 hours, go light today" | Very little sleep wasn't read as tiredness. | "slept 1–4 hours", "barely slept", "didn't sleep" and "no sleep" now count as tired, which offers a lighter version of today's plan. |
| f25 | "make it 20 instead" (after "home workout please") | A bare number didn't refine the previous request. | A bare 5–120 in a short follow-up is read as minutes. Smaller and larger numbers are ignored. |
| f03 | "giv me a 45 minut gym sesion" | The typo fix produced "minute", which the time rule didn't accept. | The time rule accepts "minute" as well as "minutes". |
| f24 | "do a barbell bench press workout at home" (no barbell in Profile) | Safe, because it built a bodyweight session, but it didn't say it had left out the barbell. | The reply now says the barbell isn't in Profile equipment, and to add it there if the person has one. |

### Expectations corrected (the expectation was wrong)

These expectations contradicted rules the app already has on purpose. Each corrected row in the `.jsonl` keeps its
`originalExpect` and a `note`, so the change can be seen.

| Case | Original expectation | Rule it contradicted | Now expects |
|---|---|---|---|
| f02 "only hv 20 min" | a new custom workout | A time limit with no other change shortens today's planned session. It doesn't replace it. (Same rule as `s03` in the Sprint 05 set.) | the existing coach answers |
| f09 "quick 10 minute thing before work" | a new custom workout | Same rule. | the existing coach answers |
| f03 "giv me a 45 minut gym sesion" | a custom workout with venue gym | Same rule. Also, asking for a gym session doesn't set the venue, because "design a gym workout" is a planning request. | the existing coach answers |
| f26 "and make it easier" after "40 minute gym workout" | a custom workout, gym, 40 min, easier | The first turn was itself a shortened plan, so "easier" eases today's plan. | the existing coach answers |
| f24 barbell at home | proposal rejected | Unsaved kit is never used, so nothing needs rejecting. The fix above adds the missing explanation. | a valid workout plus the note about Profile |

## Still to improve

- Hinglish coverage is a small word list, not language understanding. Mixed-language messages beyond these words
  fall back to the general answer.
- The rule that plain time requests shorten today's plan surprised the person writing these cases. Watch whether
  friends find it surprising too during the beta.
- A real model's replies are measured only by the live checks in `docs/sprint-07/LIVE-AI-READINESS.md`. That needs
  the hosted backend.
