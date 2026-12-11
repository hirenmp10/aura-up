import { Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { fmt, todayKey } from '../lib/date'
import { photos, type Photo } from '../services/photos'
import { useStore } from '../store/useStore'
import { Button, Card, SectionTitle } from './ui'

export function ProgressPhotos() {
  const consent = useStore((s) => s.photoConsent)
  const update = useStore((s) => s.update)
  const owner = useStore.persist.getOptions().name!
  const [list, setList] = useState<(Photo & { url: string })[]>([])
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const found = await photos.list(owner)
      setList((old) => {
        old.forEach((p) => URL.revokeObjectURL(p.url))
        return found.map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }))
      })
    } catch {
      setError('This browser can’t store photos.')
    }
  }, [owner])
  useEffect(() => {
    void load()
    return () => setList((old) => { old.forEach((p) => URL.revokeObjectURL(p.url)); return [] })
  }, [load])

  const add = async (file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      await photos.add(owner, file, todayKey(), consent)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The photo wasn’t saved.')
    }
  }

  return (
    <Card>
      <SectionTitle title="Progress photos" />
      <div className="mb-3 rounded-2xl border border-line p-3 text-sm">
        <p className="font-bold">Before you add a photo</p>
        <ul className="mt-1 list-disc pl-5 text-fog">
          <li>Photos stay on this device. They are never uploaded, synced to an account, sent to an AI or scored.</li>
          <li>“Export my data” does not include them.</li>
          <li>Clearing this browser’s data deletes them, and they can’t be recovered.</li>
        </ul>
      </div>
      <label className="mb-3 flex items-start gap-3 text-sm font-bold">
        <input type="checkbox" className="mt-1 size-4 accent-lime" checked={consent} onChange={(e) => update(() => ({ photoConsent: e.target.checked }))} />
        Store my progress photos on this device
      </label>
      {!consent && list.length > 0 && <p className="mb-3 text-sm text-fog">No new photos will be added. The ones below stay on this device until you delete them.</p>}
      {consent && (
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-lime px-5 text-sm font-bold text-ink">
          Add photo
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { void add(e.target.files?.[0]); e.target.value = '' }} />
        </label>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-ember">{error}</p>}
      {list.length > 0 && (
        <ul className="mt-4 grid grid-cols-3 gap-2">
          {list.map((p) => (
            <li key={p.id}>
              <img src={p.url} alt={`Progress photo from ${fmt(p.date)}`} loading="lazy" className="aspect-[3/4] w-full rounded-xl object-cover" />
              <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-fog">
                {fmt(p.date)}
                {confirming === p.id
                  ? (
                    <span className="flex gap-1">
                      <Button variant="ghost" className="!min-h-8 !px-2 text-xs" onClick={() => setConfirming(null)}>Keep</Button>
                      <Button variant="danger" className="!min-h-8 !px-2 text-xs" onClick={() => void photos.remove(owner, p.id).then(() => { setConfirming(null); return load() })}>Delete</Button>
                    </span>
                  )
                  : <button type="button" aria-label={`Delete photo from ${fmt(p.date)}`} className="grid size-8 place-items-center" onClick={() => setConfirming(p.id)}><Trash2 size={14} /></button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
