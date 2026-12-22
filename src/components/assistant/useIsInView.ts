import { useEffect, useState, type RefObject } from 'react'

/** Whether any of the element can be seen: not scrolled away, and not in a drawer that is closed. True where the browser cannot tell. */
export function useIsInView(ref: RefObject<HTMLElement>): boolean {
  const canTell = typeof IntersectionObserver !== 'undefined'
  const [isInView, setIsInView] = useState(!canTell)

  useEffect(() => {
    if (!canTell || !ref.current) return

    const observer = new IntersectionObserver((entries) => setIsInView(entries.at(-1)!.isIntersecting))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref, canTell])

  return isInView
}
