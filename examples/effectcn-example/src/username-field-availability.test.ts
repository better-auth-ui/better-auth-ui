import { expect, it, vi } from "vitest"
import { usernameAvailability } from "./components/auth/username-field-availability"

it("debounces edits, ignores stale checks, and clears feedback for unchanged values, failure and disposal", async () => {
  vi.useFakeTimers()
  try {
    const first = Promise.withResolvers<boolean>()
    const check = vi.fn<(value: string) => Promise<boolean>>(
      async (value: string) => {
        if (value === "first") return first.promise
        if (value === "error") throw new Error("unavailable")
        return false
      }
    )
    const render = vi.fn<(value: boolean | undefined) => void>()
    const observer = usernameAvailability({ current: "saved", check, render })
    observer.edit("skip")
    observer.edit(" first ")
    await vi.advanceTimersByTimeAsync(499)
    expect(check).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(check.mock.calls).toStrictEqual([["first"]])
    observer.edit("second")
    await vi.advanceTimersByTimeAsync(500)
    expect(render).toHaveBeenLastCalledWith(false)
    first.resolve(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(render).toHaveBeenLastCalledWith(false)
    observer.edit("error")
    await vi.advanceTimersByTimeAsync(500)
    expect(render).toHaveBeenLastCalledWith(undefined)
    observer.edit("saved")
    await vi.advanceTimersByTimeAsync(500)
    observer.edit(" ")
    await vi.advanceTimersByTimeAsync(500)
    observer.edit("disposed")
    observer.dispose()
    await vi.advanceTimersByTimeAsync(500)
    expect(check.mock.calls).toStrictEqual([["first"], ["second"], ["error"]])
  } finally {
    vi.useRealTimers()
  }
})
