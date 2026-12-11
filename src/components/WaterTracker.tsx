import { motion } from 'framer-motion'
import { Droplet, RotateCcw } from 'lucide-react'
import { useStore } from '../store/useStore'
import { Button, Card, SectionTitle } from './ui'

export function WaterTracker({ date }: { date: string }) {
  const water = useStore((s) => s.water)
  const target = useStore((s) => s.targets.waterMl)
  const { addWater, undoWater } = useStore.getState()
  const entries = water.filter((w) => w.date === date)
  const total = entries.reduce((a, w) => a + w.ml, 0)
  const glasses = Math.ceil(target / 250)

  return (
    <Card>
      <SectionTitle
        title="Hydration"
        action={<span className="text-sm font-bold text-aqua">{(total / 1000).toFixed(2)} / {(target / 1000).toFixed(2)} L</span>}
      />
      <div className="mb-4 flex gap-1" aria-hidden>
        {Array.from({ length: glasses }, (_, i) => (
          <div key={i} className="relative h-12 flex-1 overflow-hidden rounded-lg bg-aqua/10">
            <motion.div
              className="absolute inset-x-0 bottom-0 bg-aqua"
              initial={false}
              animate={{ height: `${Math.max(0, Math.min(1, total / 250 - i)) * 100}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <Button variant="ghost" className="flex-1" onClick={() => addWater(date, 250)}><Droplet size={15} className="text-aqua" />+250 ml</Button>
        <Button variant="ghost" className="flex-1" onClick={() => addWater(date, 500)}><Droplet size={15} className="text-aqua" />+500 ml</Button>
        <Button variant="ghost" className="!px-3.5" aria-label="Undo last water entry" disabled={!entries.length} onClick={() => undoWater(date)}><RotateCcw size={16} /></Button>
      </div>
    </Card>
  )
}
