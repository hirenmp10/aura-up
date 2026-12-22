/**
 * Calm background sound, made in the browser with the Web Audio API: no recordings, so nothing to license or
 * download, and it works offline. Four soundscapes, plus a bell for start, end and pose changes and a soft tone
 * at each breath. Everything fades in and out; nothing starts until the person presses a button.
 */
export type Sound = 'off' | 'drone' | 'bowls' | 'ocean' | 'rain'

export const SOUNDS: { id: Sound; name: string; detail: string }[] = [
  { id: 'drone', name: 'Soft drone', detail: 'Warm low tones that swell slowly' },
  { id: 'bowls', name: 'Singing bowls', detail: 'Bowls struck now and then over a quiet hum' },
  { id: 'ocean', name: 'Ocean', detail: 'Slow waves rolling in and out' },
  { id: 'rain', name: 'Rain', detail: 'Steady soft rain' },
  { id: 'off', name: 'Silence', detail: 'Voice and bells only' },
]

const KEY = 'fitnessapp:calm-sound'
export interface SoundSettings { sound: Sound; volume: number; tones: boolean }
const DEFAULTS: SoundSettings = { sound: 'bowls', volume: 0.6, tones: true }

export function loadSound(): SoundSettings {
  try {
    const v = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
    return SOUNDS.some((s) => s.id === v.sound) ? v : DEFAULTS
  } catch {
    return DEFAULTS
  }
}
export function saveSound(s: SoundSettings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* preference only */ }
}

type Ctx = AudioContext
const AC = (): (typeof AudioContext) | undefined => (typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)

function noise(ctx: Ctx, kind: 'brown' | 'pink', seconds = 6): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let last = 0, b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5 }
      else { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11 }
    }
    // fade the loop's ends into each other so it does not click
    const f = Math.floor(ctx.sampleRate * 0.05)
    for (let i = 0; i < f; i++) { const g = i / f; d[i] *= g; d[len - 1 - i] *= g }
  }
  return buf
}

function reverb(ctx: Ctx, seconds = 3.5): ConvolverNode {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6)
  }
  const c = ctx.createConvolver()
  c.buffer = buf
  return c
}

/** A slow sine that moves a gain between lo and hi. */
function swell(ctx: Ctx, param: AudioParam, lo: number, hi: number, hz: number, stops: (() => void)[]) {
  param.value = (lo + hi) / 2
  const lfo = ctx.createOscillator()
  const depth = ctx.createGain()
  lfo.frequency.value = hz
  depth.gain.value = (hi - lo) / 2
  lfo.connect(depth).connect(param)
  lfo.start()
  stops.push(() => lfo.stop())
}

export class Soundscape {
  private ctx: Ctx | null = null
  private master: GainNode | null = null
  private wet: ConvolverNode | null = null
  private bed: GainNode | null = null
  private stops: (() => void)[] = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private settings: SoundSettings

  constructor(settings = loadSound()) { this.settings = settings }

  get state(): AudioContextState | 'none' { return this.ctx?.state ?? 'none' }
  get playing(): Sound { return this.bed ? this.settings.sound : 'off' }

  /** Call from a tap or click: browsers only allow sound after one. */
  async unlock() {
    const C = AC()
    if (!C) return false
    if (!this.ctx) {
      this.ctx = new C()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.settings.volume
      this.master.connect(this.ctx.destination)
      this.wet = reverb(this.ctx)
      const wetGain = this.ctx.createGain()
      wetGain.gain.value = 0.35
      this.wet.connect(wetGain).connect(this.master)
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined)
    return true
  }

  setVolume(v: number) {
    this.settings = { ...this.settings, volume: v }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2)
  }

  setTones(on: boolean) { this.settings = { ...this.settings, tones: on } }

  /** Cross-fades to another soundscape ('off' fades out). */
  play(sound: Sound, fadeSec = 3) {
    this.settings = { ...this.settings, sound }
    this.fadeOut(1.5)
    if (sound === 'off' || !this.ctx || !this.master) return
    const ctx = this.ctx
    const bed = ctx.createGain()
    bed.gain.value = 0
    bed.connect(this.master)
    bed.gain.setTargetAtTime(1, ctx.currentTime, fadeSec / 3)
    this.bed = bed
    const stops: (() => void)[] = []
    this.stops = stops
    if (sound === 'drone' || sound === 'bowls') this.drone(bed, sound === 'bowls' ? 0.35 : 1, stops)
    if (sound === 'bowls') this.bowls(bed)
    if (sound === 'ocean') this.ocean(bed, stops)
    if (sound === 'rain') this.rain(bed, stops)
  }

  /** Fades everything out over `sec` seconds (a sleep session ends with a long fade). */
  fadeOut(sec = 2) {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const ctx = this.ctx, bed = this.bed, stops = this.stops
    this.bed = null
    this.stops = []
    if (!ctx || !bed) return
    bed.gain.cancelScheduledValues(ctx.currentTime)
    bed.gain.setValueAtTime(bed.gain.value, ctx.currentTime)
    bed.gain.linearRampToValueAtTime(0, ctx.currentTime + sec)
    setTimeout(() => { stops.forEach((s) => { try { s() } catch { /* already stopped */ } }); bed.disconnect() }, sec * 1000 + 200)
  }

  /** A struck bell: start, end and each new pose. */
  bell(level = 0.5) {
    if (!this.ctx || !this.master) return
    this.strike(392, level, this.master, 6)
  }

  /** A quiet tone as a breath starts: higher going in, lower going out. */
  tone(kind: 'in' | 'out') {
    if (!this.ctx || !this.master || !this.settings.tones) return
    const ctx = this.ctx
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'sine'
    o.frequency.value = kind === 'in' ? 440 : 330
    const t = ctx.currentTime
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.06, t + 0.08)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
    o.connect(g)
    g.connect(this.master)
    if (this.wet) g.connect(this.wet)
    o.start(t)
    o.stop(t + 1.7)
  }

  /** Holds everything where it is (pause), and carries on (resume). */
  pause() { void this.ctx?.suspend().catch(() => undefined) }
  resume() { void this.ctx?.resume().catch(() => undefined) }

  async close() {
    this.fadeOut(0.5)
    const ctx = this.ctx
    this.ctx = null
    this.master = null
    if (ctx) setTimeout(() => ctx.close().catch(() => undefined), 700)
  }

  private drone(out: GainNode, level: number, stops: (() => void)[]) {
    const ctx = this.ctx!
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 900
    const g = ctx.createGain()
    g.gain.value = 0.05 * level
    lp.connect(g).connect(out)
    if (this.wet) g.connect(this.wet)
    // A, E, A, C sharp, E: an open, consonant chord, each voice doubled and detuned so it shimmers.
    ;[110, 164.81, 220, 277.18, 329.63].forEach((f, i) => {
      const v = ctx.createGain()
      v.connect(lp)
      swell(ctx, v.gain, 0.15, 0.6 - i * 0.07, 0.03 + i * 0.011, stops)
      for (const cents of [-5, 5]) {
        const o = ctx.createOscillator()
        o.type = i === 0 ? 'triangle' : 'sine'
        o.frequency.value = f
        o.detune.value = cents
        o.connect(v)
        o.start()
        stops.push(() => o.stop())
      }
    })
  }

  private strike(f: number, level: number, out: AudioNode, decay = 9) {
    const ctx = this.ctx!
    const t = ctx.currentTime + 0.02
    // Bowl-like partials: not whole-number multiples, each fading at its own rate, each a slowly beating pair.
    ;[[1, 1, decay], [2.71, 0.45, decay * 0.7], [5.15, 0.2, decay * 0.4], [8.4, 0.08, decay * 0.25]].forEach(([p, a, d]) => {
      const g = ctx.createGain()
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.09 * level * a, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + d)
      g.connect(out)
      if (this.wet) g.connect(this.wet)
      for (const beat of [0, 0.9]) {
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.value = f * p + beat
        o.connect(g)
        o.start(t)
        o.stop(t + d + 0.1)
      }
    })
  }

  private bowls(out: GainNode) {
    const notes = [130.81, 146.83, 164.81, 196, 220]
    const next = () => {
      if (this.bed !== out) return
      this.strike(notes[Math.floor(Math.random() * notes.length)], 0.8 + Math.random() * 0.4, out)
      this.timer = setTimeout(next, 8000 + Math.random() * 6000)
    }
    this.timer = setTimeout(next, 600)
  }

  private looped(buf: AudioBuffer, stops: (() => void)[]) {
    const s = this.ctx!.createBufferSource()
    s.buffer = buf
    s.loop = true
    s.start()
    stops.push(() => s.stop())
    return s
  }

  private ocean(out: GainNode, stops: (() => void)[]) {
    const ctx = this.ctx!
    const body = this.looped(noise(ctx, 'brown', 8), stops)
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 600
    swell(ctx, lp.frequency, 300, 1100, 0.08, stops)
    const g = ctx.createGain()
    swell(ctx, g.gain, 0.05, 0.5, 0.08, stops)
    body.connect(lp).connect(g).connect(out)
    // the hiss of the wash, a little behind the wave
    const foam = this.looped(noise(ctx, 'pink', 5), stops)
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 2500
    const fg = ctx.createGain()
    swell(ctx, fg.gain, 0, 0.12, 0.08, stops)
    foam.connect(hp).connect(fg).connect(out)
  }

  private rain(out: GainNode, stops: (() => void)[]) {
    const ctx = this.ctx!
    const src = this.looped(noise(ctx, 'pink', 6), stops)
    const hp = ctx.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = 500
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 6500
    const g = ctx.createGain()
    swell(ctx, g.gain, 0.32, 0.45, 0.05, stops)
    src.connect(hp).connect(lp).connect(g).connect(out)
    const low = this.looped(noise(ctx, 'brown', 7), stops)
    const lg = ctx.createGain()
    lg.gain.value = 0.15
    low.connect(lg).connect(out)
  }
}
