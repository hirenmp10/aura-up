import { AnimatePresence, motion } from 'framer-motion'
import { Minus, Plus, X } from 'lucide-react'
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useHasDemo, useStore } from '../store/useStore'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'ghost' | 'danger'
export function Button({ variant = 'primary', className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-bold transition active:scale-95 disabled:active:scale-100',
        variant === 'primary' && 'bg-lime text-ink hover:brightness-110',
        variant === 'ghost' && 'border border-line bg-raised/60 text-chalk hover:border-fog',
        variant === 'danger' && 'border border-ember/40 text-ember hover:bg-ember/10',
        className,
      )}
    />
  )
}

export function Card({ children, className, id, 'data-testid': testId }: { children: ReactNode; className?: string; id?: string; 'data-testid'?: string }) {
  return <section id={id} data-testid={testId} className={cx('rounded-3xl border border-line/70 bg-panel p-5', className)}>{children}</section>
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3">
      <h2 className="display text-2xl tracking-wide">{title}</h2>
      {action}
    </div>
  )
}

export function PageHeader({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <header className="mb-6 flex items-end justify-between gap-3">
      <div className="min-w-0">
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-[0.2em] text-lime">{eyebrow}</p>}
        <h1 className="display text-4xl sm:text-5xl">{title}</h1>
      </div>
      {action}
    </header>
  )
}

export function Chip({ active, children, onClick }: { active: boolean; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'min-h-9 shrink-0 rounded-full border px-4 text-sm font-semibold transition active:scale-95',
        active ? 'border-lime bg-lime text-ink' : 'border-line text-fog hover:text-chalk',
      )}
    >
      {children}
    </button>
  )
}

export function Segmented<T extends string>({ id, options, value, onChange, labels }: { id: string; options: readonly T[]; value: T; onChange: (v: T) => void; labels?: Partial<Record<T, string>> }) {
  const many = options.length > 4
  return (
    <div className="flex rounded-full border border-line bg-panel p-1">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={o === value}
          onClick={() => onChange(o)}
          className={cx('relative min-h-9 min-w-0 flex-1 whitespace-nowrap rounded-full font-bold capitalize transition-colors', many ? 'px-1 text-[13px] sm:px-3 sm:text-sm' : 'px-1.5 text-[13px] min-[360px]:px-3 min-[360px]:text-sm', o === value ? 'text-ink' : 'text-fog')}
        >
          {o === value && <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-lime" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
          <span className="relative">{labels?.[o] ?? o}</span>
        </button>
      ))}
    </div>
  )
}

export function ProgressBar({ value, max, color = 'var(--color-lime)' }: { value: number; max: number; color?: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-raised">
      <motion.div
        className="h-full rounded-full"
        style={{ background: color }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.min(100, max ? (value / max) * 100 : 0)}%` }}
        transition={{ duration: 0.7, ease: 'easeOut' }}
      />
    </div>
  )
}

/** Bottom sheet on mobile, centred dialog on larger screens. */
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-6"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog" aria-modal="true" aria-label={title}
            className="flex max-h-[88dvh] w-full max-w-lg flex-col rounded-t-3xl border border-line bg-panel sm:rounded-3xl"
            initial={{ y: 60 }} animate={{ y: 0 }} exit={{ y: 60 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 p-5 pb-3">
              <h2 className="display text-3xl">{title}</h2>
              <button type="button" aria-label="Close" onClick={onClose} className="grid size-10 shrink-0 place-items-center rounded-full bg-raised">
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto p-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

/** Number input that lets the user clear and retype; commits only valid, clamped numbers. */
export function NumberInput({ value, onChange, min = 0, max = 99999, className, label }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; className?: string; label: string
}) {
  const [text, setText] = useState(String(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(String(value))
  }, [value, focused])
  return (
    <input
      type="number" inputMode="decimal" aria-label={label} value={text} min={min} max={max} step="any"
      onFocus={(e) => { setFocused(true); e.target.select() }}
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value !== '' && n >= min && n <= max) onChange(n)
      }}
      onBlur={() => setFocused(false)}
      className={cx('w-full rounded-xl border border-line bg-raised px-3 py-2.5 font-bold outline-none focus:border-lime', className)}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-fog">{label}</span>
      {children}
    </label>
  )
}

export const inputClass = 'w-full rounded-xl border border-line bg-raised px-3 py-2.5 font-semibold outline-none placeholder:text-fog/60 focus:border-lime'

export function Stepper({ value, onChange, min, max, step = 1, label }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; label: string }) {
  const btn = 'grid size-10 place-items-center rounded-full bg-raised active:scale-90'
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={btn} aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}><Minus size={16} /></button>
      <span className="display min-w-12 text-center text-3xl">{value}</span>
      <button type="button" className={btn} aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}><Plus size={16} /></button>
    </div>
  )
}

export function Photo({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className={cx('overflow-hidden bg-raised', className)}>
      {/* Third-party photos: no referrer is sent, and they load only when near the screen, to save mobile data. */}
      {!failed && <img src={src} alt={alt} referrerPolicy="no-referrer" loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />}
    </div>
  )
}

export function DemoTag() {
  return <span className="rounded-md border border-iris/50 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-iris">Demo</span>
}

export function DemoBanner() {
  const hasDemo = useHasDemo()
  const clearDemo = useStore((s) => s.clearDemo)
  if (!hasDemo) return null
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-iris/40 bg-iris/10 px-4 py-3 text-sm">
      <span className="flex items-center gap-2"><DemoTag /> Includes sample data, not your real measurements.</span>
      <button type="button" onClick={clearDemo} className="font-bold text-iris underline underline-offset-4">Clear demo data</button>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-line px-4 py-8 text-center text-sm text-fog">{children}</p>
}
