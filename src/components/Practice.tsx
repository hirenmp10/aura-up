import { exerciseById } from '../data/exercises'
import { isAllowed } from '../engine/constraints'
import { practiceCue, practiceHistory } from '../engine/practice'
import { todayKey } from '../lib/date'
import { useStore } from '../store/useStore'
import { useConstraints } from './LimitNote'
import { Card } from './ui'

export function Practice() {
  const c = useConstraints()
  const logs = useStore(s=>s.workouts)
  const history = practiceHistory(logs, todayKey())
  const path = ['wall-pushup','incline-pushup','pushup','diamond-pushup']
  const families = [path,['bw-squat','split-squat'],['plank','side-plank']]
  return <Card>
    <h2 className="display text-2xl">Calisthenics & tube practice</h2>
    <p className="my-2 text-sm text-fog">Push-up path · practise with control. Progress only after consistently comfortable, pain-free form. Counts alone cannot establish mastery.</p>
    <ol className="grid gap-2 sm:grid-cols-2">{path.map(id => {
      const e = exerciseById(id)
      const row = history.find(x => x.id === id && !x.assistance)
      return <li className="rounded-xl bg-raised p-3 text-sm" key={id}>{e.name}
        <p className="text-xs text-fog">{row ? `Best set · ${row.best} reps` : 'No logged set'} · {isAllowed(e,c) ? 'Fits current settings' : 'Outside current settings'}</p>
      </li>
    })}</ol>
    <p className="mt-3 text-fog">Before moving up, check that the earlier variation feels comfortable, controlled and pain-free. For pull-ups, use a rated bar and get help with unfamiliar setups. Assistance changes the comparison.</p>
    {families.map(family=>{
      const current = history.find(x=>!x.assistance && family.includes(x.id))
      if(!current) return null
      const next = family[family.indexOf(current.id)+1]
      const review = next && practiceCue(logs,todayKey(),current.id) && isAllowed(exerciseById(next),c) && isAllowed(exerciseById(current.id),c)
      return <p className="my-2 text-sm" key={current.id}>{exerciseById(current.id).name} · {review
        ? 'You reported comfortable control on two days. Review '+exerciseById(next).name+' with a trainer before trying a different variation.'
        : 'Record difficulty and control on separate days. Skip painful movements.'}</p>
    })}
    <p className="my-3 text-xs text-fog">Tube labels are nominal. Compare only like setups. Build controlled reps before changing resistance. Difficulty is for the whole workout.</p>
    {!history.length && <p>Finish a set to see practice history here.</p>}
    {history.map(({id, assistance, history: entries, best}) => {
      const e = exerciseById(id)
      return <details key={id+(assistance ?? '')} className="my-2 text-sm">
        <summary className="cursor-pointer font-bold">{e.name}{assistance && ' · '+assistance+' assistance'} · {entries.length} sessions · {new Set(entries.map(x=>x.date)).size} days · best set {best} {e.measure}</summary>
        {entries.map((h,i) => <p className="text-fog" key={i}>{h.date} · {h.sets} sets · {h.total} {e.measure} total {h.difficulty && `· difficulty ${h.difficulty}/5`} {[h.note?.feeling,h.note?.assistance,h.note?.control].filter(Boolean).join(' · ')}</p>)}
      </details>
    })}
  </Card>
}
