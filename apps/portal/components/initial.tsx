/** A person's first letter in a circle. */
export function Initial({ name }: { name: string }) {
  return <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium uppercase">{name.slice(0, 1)}</span>
}
