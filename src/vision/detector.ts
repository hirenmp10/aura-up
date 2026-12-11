/**
 * On-device pose detection with MediaPipe. The library, its WebAssembly and the
 * model are all served by this app and loaded only when the camera is used.
 */
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import type { Landmark } from './geometry'
import { blockTelemetry } from './privacy'

export const MODEL_PATH = 'models/pose_landmarker_lite.task'

export class ModelMissingError extends Error {
  constructor() {
    super('The pose model isn’t installed. Run “npm run fetch-model”, then try again.')
    this.name = 'ModelMissingError'
  }
}

export interface PoseDetector {
  detect(video: HTMLVideoElement, timestamp: number): Landmark[] | null
  close(): void
}

async function loadModel() {
  const response = await fetch(`${import.meta.env.BASE_URL}${MODEL_PATH}`)
  // A dev server answers unknown paths with the app's HTML.
  if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new ModelMissingError()
  return new Uint8Array(await response.arrayBuffer())
}

export async function createPoseDetector(): Promise<PoseDetector> {
  if (typeof WebAssembly === 'undefined') throw new Error('This browser can’t run pose detection.')
  blockTelemetry()
  const model = await loadModel()
  const { PoseLandmarker } = await import('@mediapipe/tasks-vision')
  const create = (delegate: 'GPU' | 'CPU') =>
    PoseLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetBuffer: model.slice(), delegate }, runningMode: 'VIDEO', numPoses: 1 },
    )
  const landmarker = await create('GPU').catch(() => create('CPU'))
  return {
    detect: (video, timestamp) => landmarker.detectForVideo(video, timestamp).landmarks[0] ?? null,
    close: () => landmarker.close(),
  }
}
