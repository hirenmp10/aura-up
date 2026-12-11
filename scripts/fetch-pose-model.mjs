// Downloads Google's MediaPipe Pose Landmarker (lite) model into public/models.
// Run once: npm run fetch-model
import { mkdir, writeFile } from 'node:fs/promises'

const URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'
const target = new globalThis.URL('../public/models/pose_landmarker_lite.task', import.meta.url)

const response = await fetch(URL)
if (!response.ok) throw new Error(`Download failed: ${response.status}`)
const bytes = Buffer.from(await response.arrayBuffer())
await mkdir(new globalThis.URL('.', target), { recursive: true })
await writeFile(target, bytes)
console.log(`Saved ${(bytes.length / 1e6).toFixed(1)} MB to public/models/pose_landmarker_lite.task`)
