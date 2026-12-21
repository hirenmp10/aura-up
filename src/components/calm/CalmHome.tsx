import { ChevronRight, Leaf, Moon, Play, Wind } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { PhotoBg } from '../PhotoBg'
import { Card, SectionTitle } from '../ui'
import { CALM_SAFETY, CALM_SOURCES, FLOWS, MEDITATIONS, flowById, meditationById, type Flow, type Meditation } from '../../data/calm'
import { flowTimeline, loadCalmLog, minutesThisWeek, suggestCalm } from '../../engine/calm'
import { pick } from '../../data/images'
import { useStore } from '../../store/useStore'

const flowMinutes = (f: Flow) => Math.round(flowTimeline(f).total / 60)

/** The Yoga & calm tab: a pick for today, yoga flows, breathing and guided meditation. */
export function CalmHome() {
  const profile = useStore((s) => s.profile)
  const pickToday = suggestCalm(profile)
  const minutes = minutesThisWeek(loadCalmLog())
  const picked = pickToday.kind === 'flow' ? flowById(pickToday.id)! : meditationById(pickToday.id)!
  const pickedHref = `/calm/${pickToday.kind}/${pickToday.id}`
  const breath = MEDITATIONS.filter((m) => m.kind === 'breath')
  const guided = MEDITATIONS.filter((m) => m.kind === 'guided')

  return (
    <div className="space-y-6" data-testid="calm-home">
      <Link to={pickedHref} className="relative isolate block overflow-hidden rounded-3xl border border-lime/30 bg-panel p-5" data-testid="calm-pick">
        <PhotoBg name={picked.photo ?? pick('calm')} />
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-br from-lime/20 to-transparent" />
        <div className="relative">
          <p className="text-xs font-extrabold uppercase tracking-widest text-lime">Picked for you · {minutes} mindful min this week</p>
          <h2 className="display text-3xl italic">{picked.name}</h2>
          <p className="mt-1 max-w-[18rem] text-sm text-fog">{pickToday.reason}</p>
          <span className="mt-3 inline-flex items-center gap-1 rounded-full bg-lime px-4 py-2 text-sm font-extrabold text-ink"><Play size={14} /> Start</span>
        </div>
      </Link>

      <section>
        <SectionTitle title="Yoga flows" />
        <div className="grid gap-3 md:grid-cols-2" data-testid="yoga-list">
          {FLOWS.map((f) => (
            <Row key={f.id} to={`/calm/flow/${f.id}`} photo={f.photo} title={f.name} blurb={f.blurb} meta={`${flowMinutes(f)} min · ${f.poses.length} poses · ${f.level}`} icon={<Leaf size={13} />} />
          ))}
        </div>
      </section>

      <section>
        <SectionTitle title="Breathe" />
        <div className="grid gap-3 md:grid-cols-2" data-testid="breath-list">
          {breath.map((m) => <MedRow key={m.id} m={m} icon={<Wind size={13} />} />)}
        </div>
      </section>

      <section>
        <SectionTitle title="Meditate" />
        <div className="grid gap-3 md:grid-cols-2" data-testid="meditation-list">
          {guided.map((m) => <MedRow key={m.id} m={m} icon={m.sleep ? <Moon size={13} /> : <Leaf size={13} />} />)}
        </div>
      </section>

      <Card className="text-xs leading-relaxed text-fog">
        <p>{CALM_SAFETY}</p>
        <p className="mt-2">Every session is spoken by your device's own voice, with calm sound made on the device: nothing is downloaded or sent anywhere.
          Research behind the breathing sessions: {Object.values(CALM_SOURCES).map((s, i) => <span key={s.url}>{i ? '; ' : ''}<a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.short}</a></span>)}.
          Pose choices and the meditation scripts are ordinary practice, not measured claims.</p>
      </Card>
    </div>
  )
}

function MedRow({ m, icon }: { m: Meditation; icon: ReactNode }) {
  return <Row to={`/calm/meditation/${m.id}`} photo={m.photo} title={m.name} blurb={m.blurb} meta={`${m.minutes[0]} min${m.source ? ' · research-based' : ''}`} icon={icon} />
}

function Row({ to, photo, title, blurb, meta, icon }: { to: string; photo: Flow['photo']; title: string; blurb: string; meta: string; icon: ReactNode }) {
  return (
    <Link to={to} className="relative isolate flex min-h-28 items-center gap-3 overflow-hidden rounded-3xl border border-line/70 bg-panel p-4">
      <PhotoBg name={photo} />
      <div className="relative min-w-0 flex-1 pr-8">
        <p className="flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-widest text-lime">{icon}{meta}</p>
        <h3 className="mt-0.5 text-lg font-extrabold">{title}</h3>
        <p className="line-clamp-2 text-xs text-fog">{blurb}</p>
      </div>
      <ChevronRight size={18} className="relative shrink-0 text-fog" />
    </Link>
  )
}
