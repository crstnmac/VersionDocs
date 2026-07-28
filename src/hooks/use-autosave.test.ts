import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { useAutosave } from "@/hooks/use-autosave"

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, reject, resolve }
}

describe("useAutosave", () => {
  afterEach(() => vi.useRealTimers())

  it("does not mark a newer edit saved when an older request completes", async () => {
    vi.useFakeTimers()
    const firstSave = deferred<void>()
    const secondSave = deferred<void>()
    const save = vi
      .fn<(content: string, generation: number) => Promise<void>>()
      .mockReturnValueOnce(firstSave.promise)
      .mockReturnValueOnce(secondSave.promise)

    const { result, rerender } = renderHook(
      ({ content }) => useAutosave({ content, enabled: true, save, delay: 10 }),
      { initialProps: { content: "initial" } },
    )

    rerender({ content: "first edit" })
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(result.current.state).toBe("saving")

    rerender({ content: "second edit" })
    await act(async () => firstSave.resolve())

    expect(result.current.state).toBe("dirty")
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(save).toHaveBeenLastCalledWith("second edit", 2)

    await act(async () => secondSave.resolve())
    expect(result.current.state).toBe("saved")
  })
})
