# Exercise media

No videos are included yet.

```
public/media/exercises/<exercise id>/
  front.mp4 or front.webm        up to 20 MB
  side.mp4 or side.webm          up to 20 MB
  thumbnail.jpg, .png or .webp   up to 1 MB
```

Add a file with:

```
npm run media -- import squat side path/to/clip.mp4 --source ai_generated --license "who owns it and on what terms"
```

Then run `npm run media` to validate. A video is only shown in the app once it has a source and a licence.
New videos are labelled "Not yet verified" until someone qualified checks the movement and sets
`verificationStatus` to `verified` in `EXERCISE_MEDIA_MANIFEST.json`.

Only add footage you have the right to use. Descriptions of each movement for whoever produces the
videos are in the manifest.
