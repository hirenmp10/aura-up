# Exercise media

## Review a candidate

Keep the original outside `public/` and `dist/`. Import only footage you have the right to use. From the repository root, replace the sample path and licence with the real values.

```sh
npm run media -- import bw-squat side /path/to/clip.mp4 --source ai_generated --license "Owner and permitted use"
```

The importer prints a local path under `.media-candidates/bw-squat/` and a SHA-256 digest. Save that digest with the review. Import sets only this view to `pending`. A fresh index hides the pending view and preserves any approved front view. Existing sessions can still request the earlier approved file.

In a fresh checkout, rescans and unrelated imports preserve the metadata for private candidates whose files are absent. Those views stay hidden. To approve a pending view, use the checkout containing the reviewed file or restore the exact bytes at the original candidate path. Approval fails if the file is absent or its digest differs. Rescans still require all published files and check every candidate present locally.

Open the printed file directly in a local video player. Have someone qualified to assess exercise technique compare the movement with the catalogue at 1× and 0.5×. Check anatomy, foot contact, framing and the loop transition. Selection alone does not approve technique. If the footage changes, import it again and repeat the review.

## Publish only after approval

Use the 64 lowercase hex characters recorded for the file the reviewer approved. Replace the example placeholder.

```sh
npm run media -- approve bw-squat side --sha256 REVIEWED_SHA256
npm run media
```

Approval rechecks the digest and publishes those exact bytes to `public/media/exercises/bw-squat/side.<sha256>.mp4`. Rescans validate publications and regenerate the index. Never overwrite a published file or edit approval flags by hand. The build copies public files, including earlier approved versions. Candidate files stay local and Git ignores them.

- Use `front` or `side` for MP4 or WebM up to 20 MB. Use `thumbnail` for JPG, PNG or WebP up to 1 MB with the same review process.
- Set the source for each import to `ai_generated`, `professional` or `community`. Each view keeps its own licence and source.
- File checks cover size, signature, digest and metadata. A person checks playback and technique.

## Database footage

After migration 13, a trusted editor records the HTTPS `video_url`, lowercase `asset_sha256` of the reviewed bytes, `source` and `license` on the view’s row. In a separate update after review, set `verification_status` to `verified` with `verified_by` and `verified_at`. Match the reviewed row ID, URL and digest in that update. Replacing the asset clears its review.

Use a direct, canonical HTTPS MP4 or WebM path outside `/media/exercises/` with CORS access, no redirects, credentials, query or fragment. The player checks the downloaded bytes against the approved digest before playback. Legacy URLs alone cannot establish approval. Missing, ambiguous or mismatched footage falls back to the written steps.
