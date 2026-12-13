import { defaultAuthLocale } from "@better-auth-ui/core"
import { twoFactorLocalization } from "@better-auth-ui/core/plugins/two-factor"
import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { expect, it, vi } from "vitest"
import { AuthSettings, hasTwoFactorPlugin, twoFactorPlugin } from "../src"

it("opts in per AuthSettings root without requesting a session", async () => {
  const fetch = vi.fn<() => Promise<never>>(() =>
    Promise.reject(new Error("Unexpected network request"))
  )
  const authClient = createAuthClient({
    fetchOptions: { customFetchImpl: fetch }
  })
  const enabled = (plugins?: readonly { id: string }[]) =>
    Effect.runPromise(
      AuthSettings.pipe(
        Effect.map(hasTwoFactorPlugin),
        Effect.provide(
          AuthSettings.layer({ authClient, ...(plugins && { plugins }) })
        )
      )
    )
  expect(await enabled()).toBe(false)
  expect(await enabled([{ id: "organization" }])).toBe(false)
  expect(await enabled([twoFactorPlugin()])).toBe(true)
  expect(twoFactorPlugin()).toMatchObject({
    codeLength: 6,
    backupCodes: true,
    trustDevice: true,
    enrollmentMethods: ["totp"],
    allowPasswordless: false
  })
  expect(twoFactorPlugin().viewPaths.auth.twoFactor).toBe("two-factor")
  expect(
    twoFactorPlugin({ path: "verify-device" }).viewPaths.auth.twoFactor
  ).toBe("verify-device")
  const options = { codeLength: 8, backupCodes: false, trustDevice: false }
  expect(twoFactorPlugin(options)).toMatchObject(options)
  expect(
    twoFactorPlugin({
      enrollmentMethods: ["otp", "totp", "otp"],
      allowPasswordless: true
    })
  ).toMatchObject({
    enrollmentMethods: ["totp", "otp"],
    allowPasswordless: true
  })
  expect(fetch).not.toHaveBeenCalled()
})

it("resolves explicit overrides above locale messages independently for each root", () => {
  const authClient = createAuthClient()
  const resolve = (
    plugin: ReturnType<typeof twoFactorPlugin>,
    useLocale: boolean
  ) =>
    Effect.runSync(
      AuthSettings.pipe(
        Effect.provide(
          AuthSettings.layer({
            authClient,
            plugins: [plugin],
            ...(useLocale && {
              locale: {
                ...defaultAuthLocale,
                plugins: {
                  twoFactor: { verify: "Locale verify", done: "Locale done" }
                }
              }
            })
          })
        )
      )
    ).plugins[0]?.localization
  const customized = resolve(
    twoFactorPlugin({ localization: { verify: "Confirm code" } }),
    true
  )
  const defaults = resolve(twoFactorPlugin(), false)
  expect(customized).toStrictEqual({
    ...twoFactorLocalization,
    verify: "Confirm code",
    done: "Locale done"
  })
  expect(defaults).toStrictEqual(twoFactorLocalization)
})
