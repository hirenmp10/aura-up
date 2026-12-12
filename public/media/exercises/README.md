# Exercise media

Review candidates outside `public/` in a local video player at 1× and 0.5×.
If the browser blocks local files, put only the candidate in a separate folder,
run `python3 -m http.server 8000 --bind 127.0.0.1` there and open the file
on that local server. Stop the server with Ctrl+C. Files under `public/` can
be accessed directly regardless of player approval.

```
public/media/exercises/<exercise id>/
  front.mp4 or front.webm        up to 20 MB
  side.mp4 or side.webm          up to 20 MB
  thumbnail.jpg, .png or .webp   up to 1 MB
```

Add a file with:

```
npm run media -- import bw-squat side path/to/clip.mp4 --source ai_generated --license "who owns it and on what terms"
```

Use the importer for replacements so the new clip starts as `unverified`.
Selection alone does not approve technique. After qualified technique review,
set `verificationStatus` in `EXERCISE_MEDIA_MANIFEST.json` to `verified` for an
approved single clip. If `viewStatus` exists, it takes precedence. Set only
the reviewed key (`viewStatus.side` or `viewStatus.front`). Source and licence
are shared by both views.

For example, replacing `bw-squat`'s side clip when both views were verified
keeps `viewStatus.front` verified and resets `viewStatus.side` to unverified.
After qualified approval of the replacement, set only `viewStatus.side` to
`verified`. Keep one file per view and use the same extension for replacements.
The player reserves `/media/exercises/` for the generated index. Database
and direct URLs cannot override reviews for these paths.

Run `npm run media` to validate and regenerate the player index after edits.
Only verified videos with a source and licence enter the index.

Only add footage you have the right to use. Descriptions of each movement for whoever produces the
videos are in the manifest.
