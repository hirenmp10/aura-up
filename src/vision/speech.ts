/** Optional spoken coaching with the browser's own speech synthesis. */
export type Frequency = 'every' | 'fifth' | 'sets'
export interface VoiceSettings { muted: boolean; frequency: Frequency }

export const FREQUENCY_LABELS: Record<Frequency, string> = { every: 'Every rep', fifth: 'Every 5th', sets: 'Sets only' }

export type Kind = 'countdown' | 'rep' | 'set' | 'rest' | 'guidance'

const KEY = 'fitnessapp:voice'
const SAME_GUIDANCE_MS = 12000
const ANY_GUIDANCE_MS = 5000

export function loadVoice(): VoiceSettings {
  try {
    return { muted: false, frequency: 'every', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { muted: false, frequency: 'every' }
  }
}

export function saveVoice(v: VoiceSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(v))
  } catch {
    // preference only
  }
}

export interface Synth { speaking: boolean; speak(text: string): void; cancel(): void }

export function browserSynth(): Synth | null {
  if (typeof speechSynthesis === 'undefined') return null
  return {
    get speaking() { return speechSynthesis.speaking },
    speak: (text) => speechSynthesis.speak(new SpeechSynthesisUtterance(text)),
    cancel: () => speechSynthesis.cancel(),
  }
}

export function createSpeaker(synth: Synth | null, settings: () => VoiceSettings, now: () => number = Date.now) {
  const said = new Map<string, number>()
  let lastGuidance = -Infinity
  return {
    /** Returns true if it was spoken. `rep` is the count, for the frequency setting. */
    say(text: string, kind: Kind, rep = 0) {
      const { muted, frequency } = settings()
      if (!synth || muted) return false
      if (kind === 'rep' && (frequency === 'sets' || (frequency === 'fifth' && rep % 5 !== 0))) return false
      if (kind === 'guidance') {
        // Never talks over anything, and doesn't nag.
        const t = now()
        if (synth.speaking || t - lastGuidance < ANY_GUIDANCE_MS || t - (said.get(text) ?? -Infinity) < SAME_GUIDANCE_MS) return false
        lastGuidance = t
        said.set(text, t)
      } else {
        // Counts matter now: replace whatever is still being said.
        synth.cancel()
      }
      synth.speak(text)
      return true
    },
    stop: () => synth?.cancel(),
  }
}
