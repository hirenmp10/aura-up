# Remaining work — after Sprint 03

Ordered by what blocks testing with friends first.

## Needs you (cannot be done from the sandbox)

1. **Authorise and run the live AI check** (AI-INTEGRATION-REPORT §6): a test Supabase project, secrets set privately, one paid request, and the Anthropic Console confirming it. Until then, no "AI" claim can be made to testers.
2. **Optionally run `npm run integration` on your own machine** with Docker Desktop. It passes 10/10 in GitHub Actions on this branch (run #20, `c5f0405`), but has not been run on Windows.
3. **Run the Windows steps on Windows** (WINDOWS-SETUP.md). The PowerShell diagnostic was executed with PowerShell 7 on Linux, not Windows PowerShell 5.1.
4. **Decide whether to open a pull request** from `claude/sprint-03`. The branch is pushed; nothing is merged.

## Engineering, next sprint

| Priority | Item | Why |
| --- | --- | --- |
| P0 | Fresh held-out set written by someone other than the developer (50+ messages, including non-native phrasing) | The current set was used for fixes |
| P0 | Review real model transcripts from the live check; tune the prompt if the model contradicts drafts or over-talks | Unmeasured |
| P1 | Calisthenics progressions: dead hang, scapular pulls, negatives, inverted rows, band-assisted pull-up as library exercises with prerequisites | The pull-up goal currently gets rows and accessories only |
| P1 | Multi-turn edits of a Coach draft ("make it shorter" after a custom workout) to revise the pending card instead of today's plan | Works for the plan, not yet for an unconfirmed card |
| P1 | Weekly summary: planned vs done, missed and partial, mode mix, cached so a refresh does not re-ask the AI | Partly exists (`weekly_report`) |
| P1 | Undo for lasting Coach changes (modes, days, exclusions) from the Coach history | Profile and the exercise page can undo, the Coach can't |
| P2 | Exercise videos: 0 of 59 have playable media | Unchanged since Sprint 02 |
| P2 | Real-phone pass (keyboard, slow network, iOS Safari) | Only emulated widths 320–1366 were checked |
| P2 | Non-English understanding | Heuristics are English |
| P2 | Simplify the structured-output schema if the hosted API rejects any part | Unverified against the real API |

## Before inviting friends (checklist)

- [ ] Live AI check passed, or AI kept off and the Coach described as offline
- [x] Integration suite green in CI on this branch (run #20, `c5f0405`)
- [ ] Sign-in, account isolation, consent withdrawal, export and deletion verified on the hosted test project
- [ ] Exercise technique and tube safety text reviewed by a qualified person
- [ ] Spending cap set in the Anthropic Console; `AI_PER_DAY` and monthly token limits reviewed
- [ ] A named person collects feedback, using the template in `docs/COACH-AND-BETA.md`
