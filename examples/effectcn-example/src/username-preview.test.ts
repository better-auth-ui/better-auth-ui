import { expect, it } from "vitest"
import { previewClient } from "./stories/username/fixture"

it.each([
  ["grace", false],
  ["new.handle", true]
] as const)(
  "checks %s against the synthetic availability provider",
  async (username, available) => {
    const response = await previewClient.isUsernameAvailable({ username })
    expect(response.error).toBeNull()
    expect(response.data).toStrictEqual({ available })
  }
)
