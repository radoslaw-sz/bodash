import * as React from "react"

/**
 * False while the server HTML is hydrating, true afterwards.
 * Values that exist only in the browser (stored theme, locale) must wait for
 * this, or the first client render will not match the server HTML.
 */
export function useMounted() {
  const [mounted, setMounted] = React.useState(false)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  return mounted
}
