import { Effect, Fiber, type Layer, type Scope } from "effect"
import { makeOrganizationStoryLayer } from "./organization-story-layer"

type PreviewServices = Layer.Success<
  ReturnType<typeof makeOrganizationStoryLayer>
>

export function renderPreviewCanvas(
  seed: Parameters<typeof makeOrganizationStoryLayer>[0],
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
    application.pipe(
      Effect.provide(makeOrganizationStoryLayer(seed)),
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
