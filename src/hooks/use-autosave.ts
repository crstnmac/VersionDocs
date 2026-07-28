import { useCallback, useEffect, useRef, useState } from "react"

export type AutosaveState =
  | "clean"
  | "dirty"
  | "saving"
  | "saved"
  | "save_failed"

interface UseAutosaveOptions {
  content: string
  enabled: boolean
  save: (content: string, generation: number) => Promise<void>
  delay?: number
}

export function useAutosave({
  content,
  enabled,
  save,
  delay = 500,
}: UseAutosaveOptions) {
  const [state, setState] = useState<AutosaveState>("clean")
  const [error, setError] = useState<unknown>(null)
  const contentRef = useRef(content)
  const generationRef = useRef(0)
  const previousContentRef = useRef(content)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const mountedRef = useRef(true)

  const persist = useCallback(async () => {
    if (!enabled) return
    if (inFlightRef.current) {
      await inFlightRef.current
      if (state === "saved" && generationRef.current === 0) return
    }

    const generation = generationRef.current
    const value = contentRef.current
    setState("saving")
    setError(null)

    const request = save(value, generation)
    inFlightRef.current = request
    try {
      await request
      if (!mountedRef.current) return
      setState(generationRef.current === generation ? "saved" : "dirty")
    } catch (saveError) {
      if (!mountedRef.current) return
      setError(saveError)
      setState("save_failed")
      throw saveError
    } finally {
      if (inFlightRef.current === request) inFlightRef.current = null
    }
  }, [enabled, save, state])

  useEffect(() => {
    contentRef.current = content
    if (content === previousContentRef.current) return

    previousContentRef.current = content
    generationRef.current += 1
    setState("dirty")
    setError(null)

    if (timerRef.current) clearTimeout(timerRef.current)
    if (enabled) {
      timerRef.current = setTimeout(() => {
        void persist().catch(() => {})
      }, delay)
    }
  }, [content, delay, enabled, persist])

  useEffect(
    () => () => {
      mountedRef.current = false
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const flush = useCallback(async () => {
    if (timerRef.current) clearTimeout(timerRef.current)
    if (state === "dirty" || state === "save_failed") await persist()
  }, [persist, state])

  return {
    error,
    flush,
    generation: generationRef.current,
    retry: persist,
    state,
  }
}
