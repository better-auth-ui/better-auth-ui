import { Effect, Fiber, type Layer, type Scope } from "effect"
import { configureOrganizationPreview } from "./organization-preview-layout"
import { makePeopleStoryLayer } from "./people-story-layer"

type PreviewServices = Layer.Success<ReturnType<typeof makePeopleStoryLayer>>

export function renderPeopleCanvas(
  mount: (
    host: HTMLElement
  ) => Effect.Effect<unknown, never, Scope.Scope | PreviewServices>,
  story?: "roster"
) {
  const canvas = document.createElement("main")
  canvas.className =
    "flex min-h-screen w-full items-center justify-center bg-background p-6 text-foreground"
  const host = document.createElement("div")
  host.className = story === "roster" ? "w-full" : "w-full max-w-2xl"
  canvas.append(host)

  const application = Effect.gen(function* () {
    if (story === "roster") {
      yield* Effect.acquireRelease(
        Effect.sync(() => configureOrganizationPreview(canvas)),
        (release) => Effect.sync(() => release?.())
      )
    }
    yield* mount(host)
    return yield* Effect.never
  })
  const fiber = Effect.runFork(
    application.pipe(Effect.provide(makePeopleStoryLayer(story)), Effect.scoped)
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
