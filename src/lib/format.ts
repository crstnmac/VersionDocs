export function formatTime(iso: string): string {
  try {
    const d = new Date(iso)
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
  } catch {
    return iso
  }
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 60 * 60 * 24 * 365],
  ["month", 60 * 60 * 24 * 30],
  ["week", 60 * 60 * 24 * 7],
  ["day", 60 * 60 * 24],
  ["hour", 60 * 60],
  ["minute", 60],
]

const relativeFormatter = new Intl.RelativeTimeFormat("en-US", { numeric: "auto" })

/** A compact, human relative time like "2 hours ago" or "just now". */
export function formatRelativeTime(iso: string): string {
  try {
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return iso
    const seconds = Math.round((then - Date.now()) / 1000)
    const abs = Math.abs(seconds)
    if (abs < 45) return "just now"
    for (const [unit, unitSeconds] of RELATIVE_UNITS) {
      if (abs >= unitSeconds) {
        return relativeFormatter.format(Math.round(seconds / unitSeconds), unit)
      }
    }
    return "just now"
  } catch {
    return iso
  }
}

/** A single uppercase initial for an author avatar, falling back to "?". */
export function authorInitial(email: string): string {
  const trimmed = (email ?? "").trim()
  return trimmed ? trimmed[0].toUpperCase() : "?"
}
