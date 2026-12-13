import { Effect, Fiber, type Layer, type Scope } from "effect"
import { makeProfileStoryLayer } from "./profile-story-layer"

type PreviewServices = Layer.Success<ReturnType<typeof makeProfileStoryLayer>>

export function renderProfileCanvas(
  mount: (
    host: HTMLElement
  ) => Effect.Effect<unknown, never, Scope.Scope | PreviewServices>,
  configureCanvas?: (canvas: HTMLElement) => (() => void) | undefined
) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = "w-full max-w-2xl"
  canvas.append(host)

  const application = Effect.gen(function* () {
    if (configureCanvas) {
      yield* Effect.acquireRelease(
        Effect.sync(() => configureCanvas(canvas)),
        (release) => Effect.sync(() => release?.())
      )
    }
    yield* mount(host)
    return yield* Effect.never
  })
  const fiber = Effect.runFork(
    application.pipe(Effect.provide(makeProfileStoryLayer()), Effect.scoped)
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
