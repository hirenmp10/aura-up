import { ArrowRight, MessageCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Card, SectionTitle } from '../ui'
import { insightLines, recoveryLines } from './insights'
import type { Training } from './useTraining'

export function InsightsCard({ t }: { t: Training }) {
  return (
    <Card>
      <SectionTitle title="Insights" action={<Link to="/progress" className="flex items-center gap-1 text-sm font-bold text-lime">Details <ArrowRight size={15} /></Link>} />
      <ul className="space-y-2 text-sm">{insightLines(t).map((x) => <li key={x}>{x}</li>)}</ul>
      <h3 className="mb-1 mt-4 text-xs font-bold uppercase tracking-wider text-aqua">Recovery</h3>
      <ul className="space-y-1 text-sm text-fog">{recoveryLines(t).map((x) => <li key={x}>{x}</li>)}</ul>
      <Link to="/coach" className="mt-4 flex items-center gap-2 text-sm font-bold text-lime"><MessageCircle size={16} /> Ask the coach</Link>
    </Card>
  )
}
