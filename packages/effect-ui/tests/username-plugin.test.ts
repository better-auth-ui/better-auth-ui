import { defaultAuthLocale } from "@better-auth-ui/core"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  readUsernameOptions,
  usernameLocalization,
  usernamePlugin
} from "../src"

const resolve = (...plugins: ReturnType<typeof usernamePlugin>[]) =>
  Effect.runSync(
    AuthSettings.pipe(
      Effect.provide(
        AuthSettings.layer({
          authClient: createAuthClient(),
          plugins,
          locale: {
            ...defaultAuthLocale,
            plugins: {
              username: {
                username: "Locale name",
                usernamePlaceholder: "Locale placeholder"
              }
            }
          }
        })
      )
    )
  )

it("resolves username options per registered root without adding a route", () => {
  expect(readUsernameOptions(resolve())).toStrictEqual(Option.none())
  const defaults = usernamePlugin()
  expect(defaults).not.toHaveProperty("viewPaths")
  expect(
    Option.getOrThrow(readUsernameOptions(resolve(defaults)))
  ).toStrictEqual({
    displayUsername: false,
    isUsernameAvailable: false,
    usernamePrefix: "",
    minUsernameLength: 3,
    maxUsernameLength: 30,
    localization: {
      ...usernameLocalization,
      username: "Locale name",
      usernamePlaceholder: "Locale placeholder"
    }
  })
  const options = {
    displayUsername: true,
    isUsernameAvailable: true,
    usernamePrefix: "@",
    minUsernameLength: 4,
    maxUsernameLength: 12,
    localization: { username: "Handle" }
  }
  const configured = resolve(usernamePlugin(options))
  expect(Option.getOrThrow(readUsernameOptions(configured))).toStrictEqual({
    ...options,
    localization: {
      ...usernameLocalization,
      username: "Handle",
      usernamePlaceholder: "Locale placeholder"
    }
  })
  expect(
    configured.additionalFields.map(({ name, label }) => [name, label])
  ).toStrictEqual([
    ["username", "Handle"],
    ["displayUsername", usernameLocalization.displayUsername]
  ])
})
