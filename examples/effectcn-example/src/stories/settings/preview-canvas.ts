import { accountSettingsLayer } from "@better-auth-ui/effect-ui"
import { Effect, Fiber, type Layer, type Scope } from "effect"
import { makeAccountStoryClient } from "../../account-settings-story-client"

type PreviewServices = Layer.Success<ReturnType<typeof accountSettingsLayer>>

export const previewProfile = { username: false }

export const previewAccount = {
  profile: previewProfile,
  showAppearance: false,
  showManageAccounts: false
}

export function renderPreviewCanvas(
  mount: (
    host: HTMLElement
  ) => Effect.Effect<unknown, never, Scope.Scope | PreviewServices>
) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "w-full max-w-2xl"
  canvas.append(host)

  const application = Effect.gen(function* () {
    yield* mount(host)
    return yield* Effect.never
  })

  const fiber = Effect.runFork(
    application.pipe(
      Effect.provide(accountSettingsLayer(makeAccountStoryClient())),
      Effect.scoped
    )
  )

  let attached = false
  const observer = new MutationObserver(() => {
    if (canvas.isConnected) {
      attached = true
    } else if (attached) {
      observer.disconnect()
      Effect.runFork(Fiber.interrupt(fiber))
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
  return canvas
}
