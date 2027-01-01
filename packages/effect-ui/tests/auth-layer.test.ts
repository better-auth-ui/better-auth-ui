import { defaultAuthLocale, defineAuthLocale } from "@better-auth-ui/core"
import { usernamePlugin } from "@better-auth-ui/core/plugins/username"
import { createAuthClient } from "better-auth/client"
import { Array, Effect, Option } from "effect"
import { expect, it } from "vitest"
import {
  AuthSettings,
  type AuthLayerOptions,
  authLayer,
  organizationPlugin,
  readOrganizationOptions
} from "../src"

let requests = 0
const authClient = createAuthClient({
  baseURL: "http://127.0.0.1:9",
  fetchOptions: {
    customFetchImpl: () => {
      requests += 1
      return Promise.reject(new Error("configuration must not make requests"))
    }
  }
})

const translated = defineAuthLocale({
  languageTag: "es-ES",
  localization: {
    ...defaultAuthLocale.localization,
    auth: { ...defaultAuthLocale.localization.auth, signIn: "Iniciar sesión" }
  },
  plugins: {
    username: { username: "Nombre de usuario", usernamePlaceholder: "Usuario" }
  }
})

function settings(options: Omit<AuthLayerOptions, "authClient"> = {}) {
  return Effect.runPromise(
    AuthSettings.pipe(
      Effect.provide(AuthSettings.layer({ authClient, ...options }))
    )
  )
}

it("provides English settings and no plugins by default, without calling Better Auth", async () => {
  const resolved = await settings()
  expect(resolved.authClient).toBe(authClient)
  expect(resolved.locale.languageTag).toBe("en-US")
  expect(resolved.localization.auth.signIn).toBe("Sign In")
  expect(resolved.plugins).toStrictEqual([])
  expect(resolved.additionalFields).toStrictEqual([])
  expect(resolved.emailAndPassword).toStrictEqual({ strengthMeter: true })
  expect(requests).toBe(0)
})

it.each([false, true])(
  "exposes an explicit password UI signal (%s) without changing the omitted shape",
  async (enabled) => {
    expect(
      (await settings({ emailAndPassword: { enabled } })).emailAndPassword
    ).toStrictEqual({ enabled, strengthMeter: true })
    expect((await settings()).emailAndPassword).toStrictEqual({
      strengthMeter: true
    })
  }
)

it("keeps dynamic role labels local to the root without configuring its client", async () => {
  const permissions = { documents: { actions: { read: "View documents" } } }
  const configured = await settings({
    plugins: [organizationPlugin({ dynamicAccessControl: { permissions } })]
  })
  expect(
    readOrganizationOptions(configured).dynamicAccessControl
  ).toStrictEqual({
    enabled: true,
    permissions
  })
  expect(configured.authClient).toBe(authClient)
  expect(
    readOrganizationOptions(await settings()).dynamicAccessControl
  ).toBeUndefined()
  expect(requests).toBe(0)
})

it("keeps the legacy factory equivalent to the static Layer", async () => {
  const options = {
    locale: translated,
    localization: { auth: { signIn: "Acceder" } },
    emailAndPassword: { strengthMeter: false }
  }
  // oxlint-disable-next-line typescript/no-deprecated -- Exercise the public compatibility export.
  const layer = authLayer({ authClient, ...options })
  const legacy = await Effect.runPromise(
    AuthSettings.pipe(Effect.provide(layer))
  )

  expect(legacy).toStrictEqual(await settings(options))
  expect(legacy.authClient).toBe(authClient)
  expect(legacy.emailAndPassword).toStrictEqual({ strengthMeter: false })
  expect(requests).toBe(0)
})

it("uses Core precedence for app overrides and username plugin fields", async () => {
  const plugin = usernamePlugin({
    displayUsername: true,
    localization: { usernamePlaceholder: "Tu usuario" }
  })
  const resolved = await settings({
    locale: translated,
    localization: { auth: { signIn: "Acceder" } },
    plugins: [plugin]
  })
  expect(resolved.locale).toStrictEqual({ ...translated, direction: "ltr" })
  expect(resolved.localization.auth.signIn).toBe("Acceder")
  expect(resolved.localization.auth.email).toBe(
    defaultAuthLocale.localization.auth.email
  )
  expect(Array.map(resolved.plugins, ({ id }) => id)).toStrictEqual([
    "username"
  ])
  expect(
    Option.getOrUndefined(
      Array.findFirst(
        resolved.additionalFields,
        ({ name }) => name === "username"
      )
    )
  ).toMatchObject({
    label: "Nombre de usuario",
    placeholder: "Tu usuario",
    required: true
  })
  const maybeDisplay = Array.findFirst(
    resolved.additionalFields,
    ({ name }) => name === "displayUsername"
  )
  expect(Option.getOrUndefined(maybeDisplay)).toBeDefined()
  expect(Option.getOrUndefined(maybeDisplay)).not.toHaveProperty("required")
  expect(plugin.additionalFields[0]?.label).toBe("Username")
  expect(requests).toBe(0)
})

it("resolves app-configured fields after plugin fields without leaking across roots", async () => {
  const fields = [
    { name: "username", type: "string", label: "Account name" },
    {
      name: "themeLabel",
      type: "string",
      label: "Theme label",
      signUp: "above"
    },
    {
      name: "showWelcome",
      type: "boolean",
      label: "Show welcome",
      signUp: true
    }
  ] as const
  const plugin = usernamePlugin()
  const [configured, other] = await Promise.all([
    settings({ plugins: [plugin], additionalFields: fields }),
    settings({ plugins: [plugin] })
  ])
  expect(configured.additionalFields).toStrictEqual(fields)
  expect(other.additionalFields).toStrictEqual(plugin.additionalFields)
  expect(requests).toBe(0)
})

it("keeps separately provided root settings isolated", async () => {
  const [spanish, english] = await Promise.all([
    settings({
      locale: translated,
      plugins: [usernamePlugin()],
      emailAndPassword: { strengthMeter: false }
    }),
    settings()
  ])
  expect(spanish.localization.auth.signIn).toBe("Iniciar sesión")
  expect(spanish.additionalFields[0]?.placeholder).toBe("Usuario")
  expect(english.localization.auth.signIn).toBe("Sign In")
  expect(english.plugins).toStrictEqual([])
  expect(english.additionalFields).toStrictEqual([])
  expect(spanish.emailAndPassword).toStrictEqual({ strengthMeter: false })
  expect(english.emailAndPassword).toStrictEqual({ strengthMeter: true })
  expect(requests).toBe(0)
})
