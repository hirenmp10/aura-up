import { Award, PartyPopper } from 'lucide-react'
import { Button, Card, DemoBanner, Empty, PageHeader, ProgressBar, SectionTitle, cx } from '../components/ui'
import { CHALLENGES, badges, challengeProgress, level, milestones, pickChallenge, recommendedChallenge, weekStreak, xpEvents, type ChallengeId } from '../engine/gamify'
import { mondayOf } from '../engine/generator'
import { dayLabel, todayKey } from '../lib/date'
import { useStore } from '../store/useStore'

export default function Rewards() {
  const data = useStore()
  const today = todayKey()
  const events = xpEvents(data, today)
  const total = events.reduce((a, e) => a + e.xp, 0)
  const lv = level(total)
  const all = badges(data, today)
  const earned = all.filter((b) => b.earnedOn).sort((a, b) => b.earnedOn!.localeCompare(a.earnedOn!))
  const fresh = milestones(data, today).filter((m) => !data.celebrated.includes(m.id))
  const week = mondayOf(today)
  const pick = data.challenges.find((c) => c.weekStart === week && c.challengeId in CHALLENGES)
  const progress = pick && challengeProgress(data, pick.challengeId as ChallengeId, week)
  const suggestion = recommendedChallenge(data, today)
  const streak = weekStreak(data, today)

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageHeader eyebrow="Motivation" title="Rewards" />
      <DemoBanner />
      {fresh.length > 0 && (
        <div role="status" className="rounded-3xl bg-lime p-4 text-ink">
          <p className="display flex items-center gap-2 text-2xl"><PartyPopper size={22} /> Nice work</p>
          <ul className="mt-1 text-sm font-bold">{fresh.map((m) => <li key={m.id}>{m.text}</li>)}</ul>
          <button type="button" className="mt-2 text-sm font-extrabold underline" onClick={() => data.update((d) => ({ celebrated: [...d.celebrated, ...fresh.map((m) => m.id)].slice(-200) }))}>Got it</button>
        </div>
      )}

      <Card>
        <div className="mb-2 flex items-end justify-between">
          <h2 className="display text-4xl">Level {lv.level}</h2>
          <span className="text-sm font-bold text-fog">{total} XP</span>
        </div>
        <ProgressBar value={total - lv.from} max={lv.next - lv.from} />
        <p className="mt-2 text-sm text-fog">{lv.next - total} XP to level {lv.level + 1}. {streak ? `${streak}-week training streak.` : 'Meet your training days this week to start a streak.'}</p>
      </Card>

      <Card>
        <SectionTitle title="This week’s challenge" />
        {progress ? (
          <>
            <p className="font-bold">{CHALLENGES[progress.id].title}</p>
            <p className="mb-2 text-sm text-fog">{CHALLENGES[progress.id].desc(progress.goal)} · {progress.value}/{progress.goal}</p>
            <ProgressBar value={progress.value} max={progress.goal} />
            {progress.done && <p className="mt-2 text-sm font-bold text-lime">Completed, +100 XP.</p>}
          </>
        ) : <p className="mb-3 text-sm text-fog">Pick one. There’s no penalty for not finishing.</p>}
        {!progress?.done && (
          <ul className="mt-3 space-y-2">
            {(Object.keys(CHALLENGES) as ChallengeId[]).filter((id) => id !== progress?.id).map((id) => (
              <li key={id} className={cx('flex items-center justify-between gap-3 rounded-2xl border p-3', id === suggestion.id ? 'border-lime/60' : 'border-line')}>
                <span className="text-sm">
                  <b>{CHALLENGES[id].title}</b>{id === suggestion.id && <span className="ml-2 text-xs font-bold text-lime">Suggested</span>}
                  <span className="block text-fog">{CHALLENGES[id].desc(challengeProgress(data, id, week).goal)}</span>
                  {id === suggestion.id && <span className="block text-xs text-fog">{suggestion.why}</span>}
                </span>
                <Button variant="ghost" onClick={() => data.update((d) => pickChallenge(d, id, today))}>{progress ? 'Switch' : 'Choose'}</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <SectionTitle title="Badges" />
        <ul className="grid grid-cols-2 gap-2">
          {all.map((b) => (
            <li key={b.id} className={cx('rounded-2xl border p-3 text-sm', b.earnedOn ? 'border-lime/60 bg-lime/10' : 'border-line')}>
              <Award size={20} className={b.earnedOn ? 'text-lime' : 'text-fog'} />
              <b className="mt-1 block">{b.title}</b>
              <span className="block text-xs text-fog">{b.desc}</span>
              <span className="block text-xs font-bold">{b.earnedOn ? `Earned ${dayLabel(b.earnedOn)}` : `${b.value}/${b.goal}`}</span>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <SectionTitle title="History" />
        {!events.length && <Empty>XP appears here as you train, rest and check in. Demo data earns nothing.</Empty>}
        <ul className="space-y-1 text-sm">
          {earned.map((b) => <li key={b.id} className="flex justify-between"><span>🏅 {b.title}</span><span className="text-fog">{dayLabel(b.earnedOn!)}</span></li>)}
          {[...events].reverse().slice(0, 20).map((e) => <li key={e.id} className="flex justify-between"><span>{e.reason} +{e.xp}</span><span className="text-fog">{dayLabel(e.date)}</span></li>)}
        </ul>
      </Card>
    </div>
  )
}
