import { AuthSettings, RequestMagicLink } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option } from "effect"
import { BrowserHost } from "effect/ui/html"
import { magicLinkPlugin } from "../../components/auth/magic-link-plugin"
import {
  MagicLinkEvent,
  magicLinkFromSettings
} from "../../components/auth/magic-link/magic-link"
import { magicLinkSentFromSettings } from "../../components/auth/magic-link/magic-link-sent"
import { renderPreviewCanvas } from "../settings/preview-canvas"

const settings = AuthSettings.layer({
  authClient: createAuthClient({
    baseURL: "https://preview.example.test",
    fetchOptions: {
      customFetchImpl: () =>
        Promise.resolve(
          Response.json({ message: "Preview only" }, { status: 400 })
        )
    }
  }),
  plugins: [magicLinkPlugin()]
})

export function renderMagicLink() {
  const canvas = renderPreviewCanvas((host) =>
    Effect.gen(function* () {
      const form = yield* magicLinkFromSettings.pipe(
        Effect.map(Option.getOrThrow)
      )
      const sent = yield* magicLinkSentFromSettings.pipe(
        Effect.map(Option.getOrThrow)
      )
      const entry = document.createElement("div")
      const confirmation = document.createElement("div")
      confirmation.hidden = true
      host.className = "w-full max-w-sm"
      host.append(entry, confirmation)
      host.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest("a"))
          event.preventDefault()
      })
      const receipt = yield* BrowserHost.mountEffect(sent, {}, confirmation)
      const notice = document.createElement("p")
      notice.className = "mt-3 text-center text-sm text-muted-foreground"
      notice.textContent =
        "Preview only. No email was sent and no account was created."
      confirmation.append(notice)
      yield* BrowserHost.mountEffect(
        form,
        {
          socialProviders: [
            { id: "github", name: "GitHub" },
            { id: "google", name: "Google" }
          ]
        },
        entry,
        {
          onEmit: MagicLinkEvent.match({
            SignedIn: () => undefined,
            RequestAcknowledged: ({ email }) => {
              receipt.setProps({ email })
              entry.hidden = true
              confirmation.hidden = false
            }
          })
        }
      )
    }).pipe(
      Effect.provide(settings),
      Effect.provide(
        RequestMagicLink.toLayer(() => Effect.succeed("Acknowledged"))
      )
    )
  )
  canvas.className =
    "flex min-h-[350px] w-full items-center justify-center bg-white p-4 text-foreground sm:p-10 dark:bg-black"
  return canvas
}
