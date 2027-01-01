import { AccountSession, accountSettingsLayer } from "@better-auth-ui/effect-ui"
import { Array, Effect, Fiber, Option, Predicate, Schema } from "effect"
import { BrowserHost } from "effect/ui/html"
import { makeAccountStoryClient } from "../../account-settings-story-client"
import {
  multiSessionPlugin,
  readMultiSessionOptions
} from "../../components/auth/multi-session-plugin"

const decode = Schema.decodeUnknownSync(
  Schema.Struct({ sessions: Schema.Array(AccountSession) })
)

// Keep the story client's session lifecycle, but use the guide's two identities.
function previewAccounts(image: string | null) {
  const send = makeAccountStoryClient()
  const davey = { name: "daveycodez", email: "daveycodez@example.com", image }
  const john = { name: "John Doe", email: "john.doe@example.com", image: null }
  const user = (sessionId: string) =>
    sessionId === "preview-ada" ? davey : john
  const read = async () => {
    const response = await send("/api/auth/account-settings", { method: "GET" })
    if (!response.ok) return undefined

    const { sessions } = decode(await response.json())
    const active = Option.getOrThrow(
      Array.findFirst(sessions, (row) => row.active)
    )
    return {
      profile: {
        ...user(active.sessionId),
        username: null,
        emailVerified: true
      },
      sessions: Array.map(sessions, (row) => ({
        ...row,
        ...user(row.sessionId)
      }))
    }
  }
  const layer = accountSettingsLayer(async (path, init) => {
    if (init.method !== "GET") return send(path, init)
    const account = await read()
    return account
      ? Response.json(account)
      : new Response(null, { status: 401 })
  })

  return { layer, read, initial: davey }
}

export function startPreview(
  host: HTMLElement,
  {
    kind,
    image
  }: {
    readonly kind: "user-button" | "manage-accounts"
    readonly image: string | null
  }
) {
  const accounts = previewAccounts(image)
  const binding = Option.getOrThrow(
    readMultiSessionOptions({ plugins: [multiSessionPlugin()] })
  )
  const application = Effect.gen(function* () {
    if (kind === "manage-accounts") {
      yield* BrowserHost.mountEffect(binding.ManageAccounts, {}, host, {
        head: false
      })
    } else {
      const menuProps = {
        align: "start" as const,
        settingsHref: "#settings",
        signOutHref: "#sign-out",
        signInHref: "#add-account"
      }
      const menu = yield* BrowserHost.mountEffect(
        binding.UserButton,
        { ...menuProps, user: accounts.initial },
        host,
        {
          head: false,
          onEmit(event) {
            if (!Predicate.isTagged(event, "AccountChanged")) return
            void accounts.read().then((account) => {
              if (account && host.isConnected)
                menu.setProps({ ...menuProps, user: account.profile })
            })
          }
        }
      )
    }
    yield* Effect.never
  })
  const fiber = Effect.runFork(
    application.pipe(Effect.provide(accounts.layer), Effect.scoped)
  )
  return () => {
    Effect.runFork(Fiber.interrupt(fiber))
  }
}
