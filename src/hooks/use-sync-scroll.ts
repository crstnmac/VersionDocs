import { useEffect } from "react"

/**
 * Keep two scroll containers in sync by scroll-position ratio.
 *
 * Whichever element the user scrolls becomes the driver; the other follows
 * proportionally. A short lock prevents the programmatic scroll of the
 * follower from feeding back and fighting the driver.
 */
export function useSyncScroll(
  a: HTMLElement | null,
  b: HTMLElement | null,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled || !a || !b) return

    let lock: HTMLElement | null = null
    let releaseTimer: ReturnType<typeof setTimeout> | undefined
    let frame = 0

    const project = (src: HTMLElement, dst: HTMLElement) => {
      const srcMax = src.scrollHeight - src.clientHeight
      const dstMax = dst.scrollHeight - dst.clientHeight
      if (srcMax <= 0 || dstMax <= 0) return
      const ratio = src.scrollTop / srcMax
      dst.scrollTop = ratio * dstMax
    }

    const makeHandler = (src: HTMLElement, dst: HTMLElement) => () => {
      if (lock && lock !== src) return
      lock = src
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => project(src, dst))
      // Release shortly after so the follower's own scroll event is ignored.
      clearTimeout(releaseTimer)
      releaseTimer = setTimeout(() => {
        lock = null
      }, 120)
    }

    const onA = makeHandler(a, b)
    const onB = makeHandler(b, a)
    a.addEventListener("scroll", onA, { passive: true })
    b.addEventListener("scroll", onB, { passive: true })

    return () => {
      a.removeEventListener("scroll", onA)
      b.removeEventListener("scroll", onB)
      cancelAnimationFrame(frame)
      clearTimeout(releaseTimer)
    }
  }, [a, b, enabled])
}
