export function LogoMark({ className = "size-5 shrink-0" }: { className?: string }) {
  return (
    <svg viewBox="0 0 26 26" aria-hidden="true" className={className}>
      <rect width="26" height="26" className="fill-ink" />
      <rect x="4" y="4" width="9" height="18" className="fill-paper" />
      <rect x="15" y="4" width="7" height="8" className="fill-signal" />
      <rect x="15" y="14" width="7" height="8" className="fill-paper" />
    </svg>
  )
}
