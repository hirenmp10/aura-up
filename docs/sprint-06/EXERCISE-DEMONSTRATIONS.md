# Exercise demonstrations: plan and review pipeline

Status on 2026-12-21: **0 of 74** catalogue exercises have a playable demonstration video. All 74 have written
cues plus a written start position, movement and finish. The 16 resistance-tube movements are not in the
media manifest yet. The full list, in filming order, is in `docs/sprint-05/MEDIA-INVENTORY.md`
(P1 31 home-beginner, P2 29 equipment, P3 14 technical lifts).

No video was created, downloaded or published in this sprint. The tools below make sure an inaccurate or
unreviewed one cannot be published by mistake.

## What the app shows

`src/components/ExerciseDemo.tsx` is the one demonstration block for any screen (it is on the exercise detail page now):

- a video **only** if a reviewed, licensed file with a pinned SHA-256 exists for that view (the existing player re-checks
  the digest before it plays);
- otherwise "No demonstration video yet. Follow the written steps.";
- always the written Start / Move / Finish guide, labelled as a written guide, plus the camera side to check yourself from.

## Review pipeline (enforced by `npm run media`)

1. `npm run media -- import <id> <front|side|thumbnail> <file> --source <ai_generated|professional|community> --license "<terms>"`
   checks the file type and size, records source and licence, and keeps it out of the build as a pending candidate.
2. `npm run media -- review <id> <view>` writes `media-reviews/<id>.<view>.<digest>.json`: a blank review naming that
   exact file, with the written description to compare it against.
3. A reviewer with a stated qualification (certified strength coach, physiotherapist or similar) watches it at 1× and
   0.5× and answers every check "pass" or "fail":
   start position · end position · movement path · range of motion · control and tempo · alignment · equipment and setup ·
   agrees with the written cues · camera shows the relevant joints · no identifiable person without a release, and no
   third-party logos, music or footage. A still thumbnail answers only the four checks a single frame can.
4. `npm run media -- approve <id> <view> --sha256 <digest>` refuses unless the candidate's bytes are unchanged **and**
   the review is for that digest and licence, names the reviewer and qualification, is dated, and every check passed.
   A failed check prints the reviewer's note. Changing the file means a new digest and a new review.
5. The database keeps the same rule for hosted media: changing a clip's URL, digest, source or licence clears its approval
   (migration 13, tested in `tests/database.test.ts`).

Tests: `tests/media-replacement.test.ts` ("publishes nothing until a qualified technique review passes…").

## Ways to get the footage

| Option | Cost | Accuracy risk | Rights | Verdict |
|---|---|---|---|---|
| Film a real person (friend or volunteer) on a phone, front and side, plain background | Free | Low if a coach checks form on the day | Needs a signed model release; you own the footage | **Recommended first**, for P1 |
| Original 3D animation: record the same filmed reps, extract pose with MediaPipe (already a dependency) and retarget onto a neutral mannequin in Blender | Free software; many hours per exercise | Medium: retargeting can bend joints wrongly; every clip still needs the same review | Original work; check the licence of any rig or character model used | Good for P2 once P1 is filmed; gives a consistent look without showing a person |
| Licensed stock or a commercial exercise-video library | Paid per clip or subscription | Varies; must still pass review | Only within the licence's terms (app use, redistribution, edits) | Needs your spending approval; not started |
| AI-generated video | Varies | High: generated limbs and joints are often anatomically wrong | Terms vary by tool | Not recommended for technique demonstrations |
| Scraping or hot-linking existing videos | – | – | Not permitted | Never |

## Realistic schedule (after the private beta starts)

1. **P1, 31 home-beginner exercises.** One filming session of about 3 hours with a volunteer, then one review session.
   About 4 to 6 clips an evening to trim, import and send for review.
2. **Tube movements, 16.** Add them to the media manifest first (one clip serves every rating), then film like P1.
3. **P2, 29 equipment exercises.** Film at a gym with permission, or animate from P1-style recordings.
4. **P3, 14 technical lifts.** Last, filmed only with a qualified coach present, because a wrong demonstration here
   carries the most injury risk.

## What needs a person

- A volunteer to film, and their signed release.
- A qualified reviewer's name and qualification for each review file.
- Any purchase of stock footage needs your approval first.
