/**
 * XP, badges and weekly challenges. Everything is recalculated from your records, so nothing
 * can be awarded twice. Rewards favour steady habits: training beyond five days a week earns
 * nothing extra, rest is rewarded, and nothing is tied to weight loss or eating less.
 */
import { exerciseById } from '../data/exercises'
import { addDays } from '../lib/date'
import type { Data } from '../store/useStore'
import { mondayOf } from './generator'
import { BODY_PARTS, goalStatus } from './measurements'
import { recordEvents } from './strength'
import { weekStreak as weekRun } from './motivation'

const MAX_REWARDED_DAYS = 5
const unique = (dates: string[]) => [...new Set(dates)].sort()

function facts(d: Data) {
  const workouts = d.workouts.filter((w) => !w.demo)
  const water = new Map<string, number>()
  for (const w of d.water.filter((x) => !x.demo)) water.set(w.date, (water.get(w.date) ?? 0) + w.ml)
  return {
    trained: unique(workouts.map((w) => w.date)),
    mobility: unique(workouts.filter((w) => w.exercises.some((e) => exerciseById(e.exerciseId)?.muscle === 'Mobility')).map((w) => w.date)),
    checkIns: unique(d.checkIns.map((c) => c.date)),
    hydrated: unique([...water].filter(([, ml]) => ml >= d.targets.waterMl).map(([date]) => date)),
    workouts,
  }
}

const inWeek = (dates: string[], start: string) => dates.filter((x) => x >= start && x <= addDays(start, 6))

export const CHALLENGES = {
  consistency: { title: 'Show up', desc: (goal: number) => `Train on ${goal} days this week`, source: 'trained' },
  checkins: { title: 'Listen to your body', desc: (goal: number) => `Do ${goal} daily check-ins this week`, source: 'checkIns' },
  hydration: { title: 'Stay watered', desc: (goal: number) => `Reach your water goal on ${goal} days`, source: 'hydrated' },
  mobility: { title: 'Loosen up', desc: (goal: number) => `Do mobility work on ${goal} days`, source: 'mobility' },
} as const

export type ChallengeId = keyof typeof CHALLENGES

const goalOf = (id: ChallengeId, d: Data) =>
  id === 'consistency' ? Math.min(4, Math.max(1, d.profile?.daysPerWeek ?? 2)) : id === 'mobility' ? 2 : 4

export function challengeProgress(d: Data, id: ChallengeId, weekStart: string) {
  const goal = goalOf(id, d)
  const days = inWeek(facts(d)[CHALLENGES[id].source], weekStart)
  return { id, goal, value: Math.min(goal, days.length), done: days.length >= goal, doneOn: days[goal - 1] ?? null }
}

/** One suggestion, chosen from how the last week went. Pain always steers towards gentler goals. */
export function recommendedChallenge(d: Data, today: string): { id: ChallengeId; why: string } {
  const since = addDays(today, -6)
  const hurting = d.checkIns.some((c) => c.date >= since && (c.painAreas.length > 0 || c.redFlag))
    || d.workouts.some((w) => !w.demo && w.date >= since && w.feedback?.discomfort)
  if (hurting) return { id: 'mobility', why: 'You reported pain or discomfort recently. Keep it gentle, and stop if anything hurts.' }
  const f = facts(d)
  if (f.checkIns.filter((x) => x >= since).length < 2) return { id: 'checkins', why: 'Regular check-ins help match training to how you feel.' }
  if (f.trained.filter((x) => x >= since).length < goalOf('consistency', d)) return { id: 'consistency', why: 'You trained a little less than planned this past week.' }
  return { id: 'hydration', why: 'Training is on track. Hydration is an easy next habit.' }
}

/** One challenge per week; a finished one can't be swapped for another. */
export function pickChallenge(d: Data, id: ChallengeId, today: string): Partial<Data> {
  const weekStart = mondayOf(today)
  const current = d.challenges.find((c) => c.weekStart === weekStart)
  if (current && challengeProgress(d, current.challengeId as ChallengeId, weekStart).done) return {}
  return { challenges: [...d.challenges.filter((c) => c.weekStart !== weekStart), { weekStart, challengeId: id }] }
}

export interface XpEvent { id: string; date: string; xp: number; reason: string }

export function xpEvents(d: Data, today: string): XpEvent[] {
  const f = facts(d)
  const out = new Map<string, XpEvent>()
  const add = (id: string, date: string, xp: number, reason: string) => {
    if (date <= today) out.set(id, { id, date, xp, reason })
  }
  const weeks = unique(f.trained.map(mondayOf))
  for (const week of weeks) {
    const days = inWeek(f.trained, week)
    days.slice(0, MAX_REWARDED_DAYS).forEach((date) => add(`train:${date}`, date, 50, 'Training day'))
    // Awarded once the week is over, for training and also resting at least two days.
    if (week < mondayOf(today) && days.length <= MAX_REWARDED_DAYS) add(`rest:${week}`, addDays(week, 6), 40, 'Balanced week with rest days')
  }
  f.checkIns.forEach((date) => add(`checkin:${date}`, date, 10, 'Check-in'))
  f.hydrated.forEach((date) => add(`water:${date}`, date, 5, 'Water goal'))
  for (const c of d.challenges) {
    if (!(c.challengeId in CHALLENGES)) continue
    const p = challengeProgress(d, c.challengeId as ChallengeId, c.weekStart)
    if (p.done) add(`challenge:${c.weekStart}`, p.doneOn!, 100, `Challenge: ${CHALLENGES[p.id].title}`)
  }
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

/** Level n starts at 100 × (n − 1)² XP. */
export function level(xp: number) {
  const n = Math.floor(Math.sqrt(Math.max(0, xp) / 100)) + 1
  return { level: n, from: 100 * (n - 1) ** 2, next: 100 * n ** 2 }
}

/** Consecutive weeks meeting your training days (capped at five). The current week can't break it. */
/** The weekly target streaks are measured against: the user's own days, never more than five. */
export const streakTarget = (d: Pick<Data, 'profile'>) => Math.min(MAX_REWARDED_DAYS, Math.max(1, d.profile?.daysPerWeek ?? 1))

export function weekStreak(d: Data, today: string) {
  return weekRun(facts(d).workouts, streakTarget(d), today).weeks
}

export function badges(d: Data, today: string) {
  const f = facts(d)
  const events = xpEvents(d, today)
  const dated = (prefix: string) => events.filter((e) => e.id.startsWith(prefix)).map((e) => e.date)
  const badge = (id: string, title: string, desc: string, dates: string[], goal: number) =>
    ({ id, title, desc, goal, value: Math.min(goal, dates.length), earnedOn: dates[goal - 1] ?? null })
  const workoutDates = f.workouts.map((w) => w.date).sort()
  return [
    badge('start', 'First session', 'Complete a workout', workoutDates, 1),
    badge('ten', 'Ten sessions', 'Complete 10 workouts', workoutDates, 10),
    badge('fifty', 'Fifty sessions', 'Complete 50 workouts', workoutDates, 50),
    badge('record', 'New best', 'Beat a personal record', recordEvents(d.workouts).map((r) => r.date), 1),
    badge('aware', 'Self-aware', 'Check in on 7 days', f.checkIns, 7),
    badge('balance', 'Well rested', '4 balanced weeks with rest days', dated('rest:'), 4),
    badge('challenger', 'Challenger', 'Finish 3 weekly challenges', dated('challenge:'), 3),
    badge('mobile', 'Supple', 'Mobility work on 10 days', f.mobility, 10),
  ]
}

/** Things worth celebrating, each with a stable id so it is shown once. */
export function milestones(d: Data, today: string) {
  const total = xpEvents(d, today).reduce((a, e) => a + e.xp, 0)
  const lv = level(total).level
  return [
    ...(lv > 1 ? [{ id: `level:${lv}`, text: `You reached level ${lv}.` }] : []),
    ...badges(d, today).filter((b) => b.earnedOn).map((b) => ({ id: `badge:${b.id}`, text: `Badge earned: ${b.title}.` })),
    ...d.challenges.filter((c) => c.challengeId in CHALLENGES && challengeProgress(d, c.challengeId as ChallengeId, c.weekStart).done)
      .map((c) => ({ id: `challenge:${c.weekStart}`, text: `Challenge complete: ${CHALLENGES[c.challengeId as ChallengeId].title}.` })),
    ...d.measureGoals.filter((g) => goalStatus(g, d.measurements).reached)
      .map((g) => ({ id: `goal:${g.part}:${g.targetCm}`, text: `${BODY_PARTS[g.part]} goal reached.` })),
  ]
}
