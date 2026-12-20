/** The Aura-Up mark: a lime aura ring around two rising chevrons. Same drawing as public/icons/aura-up.svg. */
export function AuraMark({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" aria-hidden="true" className={className}>
      <rect width="512" height="512" rx="112" fill="var(--color-ink, #0f1112)" />
      <circle cx="256" cy="256" r="196" fill="none" stroke="var(--color-lime, #c8f542)" strokeOpacity=".22" strokeWidth="10" />
      <circle cx="256" cy="256" r="164" fill="none" stroke="var(--color-lime, #c8f542)" strokeWidth="26" />
      <path d="M170 286 256 200 342 286" fill="none" stroke="var(--color-lime, #c8f542)" strokeWidth="42" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M200 344 256 288 312 344" fill="none" stroke="var(--color-lime, #c8f542)" strokeOpacity=".55" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
