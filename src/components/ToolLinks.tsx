import { CalendarDays, ChartLine, ListPlus, PersonStanding, Ruler, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'

const TOOLS = {
  builder: { to: '/builder', label: 'My workouts', icon: ListPlus },
  calendar: { to: '/calendar', label: 'Calendar', icon: CalendarDays },
  muscles: { to: '/muscles', label: 'Muscle map', icon: PersonStanding },
  analytics: { to: '/analytics', label: 'Strength', icon: ChartLine },
  body: { to: '/body', label: 'Measurements', icon: Ruler },
  rewards: { to: '/rewards', label: 'Rewards', icon: Trophy },
} as const

export function ToolLinks({ tools = ['builder', 'calendar', 'muscles'] }: { tools?: (keyof typeof TOOLS)[] }) {
  return (
    <nav aria-label="Tools" className="mb-5 grid grid-cols-3 gap-2">
      {tools.map((id) => {
        const { to, label, icon: Icon } = TOOLS[id]
        return (
          <Link key={id} to={to} className="flex flex-col items-center gap-1.5 rounded-2xl border border-line/70 bg-panel p-3 text-center text-xs font-bold transition hover:border-lime/60">
            <Icon size={20} className="text-lime" />
            {label}
          </Link>
        )
      })}
    </nav>
  )
}
