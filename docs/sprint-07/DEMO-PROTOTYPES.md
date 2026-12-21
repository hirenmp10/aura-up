# Exercise demonstration prototypes (Sprint 07, Part 4)

Status on 2026-12-21: four **original, unreviewed** side-view prototypes exist as build outputs only. None is in the
media manifest, the app or the repository. The publication rule from Sprint 06 is unchanged: a clip reaches users
only through `npm run media -- import / review / approve`, which needs a qualified reviewer to pass every check
(`docs/sprint-06/EXERCISE-DEMONSTRATIONS.md`).

## Pipeline

`scripts/demo-animation/` has no new dependency: it uses the Playwright browser and the `ffmpeg` already used for
the walkthroughs.

| File | What it does |
| --- | --- |
| `kinematics.mjs` | A 2-D body with average segment lengths. Joints come from fixed contact points: feet on the floor, hands on the floor for push-ups. A two-link solver places each knee or elbow, and returns nothing when a limb can't reach, so an impossible pose is caught and never drawn. |
| `exercises.mjs` | Keyframes for Bodyweight Squat (`bw-squat`), Push-Up (`pushup`), Glute Bridge (`glute-bridge`) and Plank (`plank`), with the written cue shown on screen at each phase. It also has automated checks run on every frame at 30 fps. |
| `render.mjs` | Draws each frame in the browser and encodes a 24 fps WebM covering two repetitions. It also writes start and hardest-position PNG stills and `REVIEW-SHEET.md`, holding each clip's SHA-256, the geometry results and the blank reviewer checklist. Every frame carries the watermark "PROTOTYPE · NOT REVIEWED · NOT FOR USE". |

To regenerate the prototypes, run `node scripts/demo-animation/render.mjs`. The output goes to `demo-prototypes/`, which is git-ignored.

### Automated checks (`tests/demo-animation.test.ts`)

These checks catch poses that are physically impossible or contradict a cue. They cannot judge coaching quality.

| Check | Squat | Push-up | Bridge | Plank |
| --- | --- | --- | --- | --- |
| Every joint can be placed and stays at or above the floor | ✓ | ✓ | ✓ | ✓ |
| Balance: the centre of mass stays over the foot | −0.03 to 0.04 m | | | |
| Body line, shoulder to ankle, at least 170° | | ✓ | | ✓ (straight) |
| Arms straight at the top (≥160°), chest at least 0.1 m off the floor | | elbow 35–172°, shoulder 0.17–0.60 m | | |
| Knees about 90° (±15°) when the hips are up | | | 74–89°, line up to 180° | |
| Depth | knee 63°, hip 58° at the bottom | | | |

**Captions (added in Sprint 08).** Each on-screen caption is also measured against the pose drawn at its keyframe.
For example, "Hands under shoulders" must be within 5 cm, "Thighs about level" within 15° of level, and "Chest just
above the floor" 10–25 cm. A caption with no rule fails the check, so a new caption has to say what it means.
`checkCaptions` in `exercises.mjs` holds the rules, and each review sheet now reports the result. All four prototypes
pass. That only means the captions describe the drawing; a qualified reviewer still has to judge the technique.

The checks found and fixed three real mistakes during development: the push-up elbow went through the floor, the bridge knees were at 48–65°, and the push-up arms were not straight at the top.

## Is 3-D worth it?

| Option | Quality | Cost and effort | Fits the review rule? |
| --- | --- | --- | --- |
| **2-D keyframed figure (this prototype)** | Clear side view of the joints the cues talk about. The figure is simple, with no depth or front view. | No new tools; about an hour per exercise to key and check. | Yes: deterministic, and each file has its own digest. |
| Blender rig with keyframed or motion-capture animation | Realistic, any camera angle | A free tool, but a lot of skilled animation time. It is a separate install outside this repository, and each clip still needs review. | Yes, once a clip is rendered |
| Video of a person, retargeted onto a 3-D rig with a pose-estimation model | Natural movement | Needs licensed source video and a release from the person filmed. Retargeting errors are common. | Yes, after review, plus the licence and release |
| Text-to-video AI generation | Looks realistic but often gets joints, contact points and counts wrong | Paid credits | Allowed as `ai_generated`, but most clips would fail review |

Recommendation: keep the 2-D pipeline for the 31 home-beginner exercises (P1 in the media inventory), where the side view carries the cues. Move to 3-D only if a reviewer says the simple figure is not clear enough, and only for the exercises they name. No 3-D framework was added.

## What is still needed before any of these can be used

1. **A qualified reviewer**, such as a certified strength coach or physiotherapist, to watch each clip at 1× and 0.5× and fill in `REVIEW-SHEET.md`.
2. **A decision on the `source` label.** These clips are original animations, which matches none of the current labels (`ai_generated`, `professional`, `community`). Adding an `original_animation` label needs a database constraint change (migration), a type change and a player label. It was deliberately left out until a reviewer approves at least one clip.
3. The usual `npm run media -- import/review/approve` steps. The watermark must be removed only by re-rendering the exact frames the reviewer saw, which produces a new digest, so the clip goes back through review.
