import { PHOTOS, type PhotoName } from '../data/images'
import { cx } from './ui'

/**
 * A photo filling its (relative, overflow-hidden) parent, darkened so text on it stays readable. `fade` sets where
 * the photo shows through: on the right of a list card, or at the top of a banner.
 */
export function PhotoBg({ name, fade = 'right' }: { name: PhotoName; fade?: 'right' | 'top' }) {
  return (
    <>
      <img src={PHOTOS[name]} alt="" aria-hidden loading="lazy" decoding="async" className="pointer-events-none absolute inset-0 size-full object-cover" />
      <div aria-hidden className={cx('pointer-events-none absolute inset-0', fade === 'right' ? 'bg-gradient-to-r from-panel from-35% via-panel/80 to-panel/15' : 'bg-gradient-to-t from-panel via-panel/70 to-ink/10')} />
    </>
  )
}
