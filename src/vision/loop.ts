/** A single self-pacing inference loop. Starting a new one stops the previous one. */

/** Leaves the main thread at least as much idle time as inference takes: 30 fps at best, 4 fps at worst. */
export const nextDelay = (averageMs: number) => Math.min(250, Math.max(33, averageMs * 2))

let stopCurrent: (() => void) | null = null

export function startLoop(step: (now: number) => void, onError: (e: unknown) => void, now: () => number = () => performance.now()) {
  stopCurrent?.()
  let running = true
  let average = 20
  let timer: ReturnType<typeof setTimeout> | undefined
  const tick = () => {
    if (!running) return
    const started = now()
    try {
      step(started)
    } catch (e) {
      stop()
      onError(e)
      return
    }
    const took = now() - started
    average = average * 0.8 + took * 0.2
    timer = setTimeout(tick, Math.max(0, nextDelay(average) - took))
  }
  const stop = () => {
    running = false
    clearTimeout(timer)
    if (stopCurrent === stop) stopCurrent = null
  }
  stopCurrent = stop
  timer = setTimeout(tick, 0)
  return stop
}
