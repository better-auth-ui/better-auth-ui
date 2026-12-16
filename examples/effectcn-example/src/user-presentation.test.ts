import { HtmlLocator, HtmlPlay, TestImages } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Effect, Layer } from "effect"
import { expect, it } from "vitest"
import { UserAvatar } from "./components/user/user-avatar"
import { UserView } from "./components/user/user-view"

const user = {
  username: "ada",
  displayUsername: "Ada L.",
  name: "Ada Lovelace",
  email: "ada@example.test"
}

const loading = HtmlLocator.role("status", { name: /^Loading user$/u })

it("shows a pending avatar unless explicit profile data is supplied", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const pendingPlay = yield* HtmlPlay.make(UserAvatar, {
          isPending: true
        })
        expect(pendingPlay.root.get(loading).attrs?.["aria-label"]).toBe(
          "Loading user"
        )

        const readyPlay = yield* HtmlPlay.make(UserAvatar, {
          isPending: true,
          user
        })
        yield* readyPlay.expect(loading).toBeAbsent()
        yield* readyPlay.expect(Locator.text("AD")).toExist()

        const customPlay = yield* HtmlPlay.make(UserAvatar, {
          user,
          fallback: "AL"
        })
        yield* customPlay.expect(Locator.text("AL")).toExist()
      })
    ).pipe(Effect.provide(TestHost.layer()))
  ))

it("replaces initials when an image loads and retains them when it fails", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const src = "/avatar.svg"
        const source = { src, referrerPolicy: "no-referrer" }
        const label = HtmlLocator.role("img", { name: /^Ada L\.$/u })
        const mount = HtmlPlay.make(UserAvatar, {
          user: { ...user, image: src }
        })
        const readyPlay = yield* mount
        yield* readyPlay.expect(Locator.text("AD")).toExist()
        yield* TestImages.load(source)
        yield* TestHost.settle
        expect(readyPlay.root.get(label).attrs?.["src"]).toBe(src)
        yield* readyPlay.expect(Locator.text("AD")).toBeAbsent()

        const brokenPlay = yield* mount
        yield* TestImages.fail(source)
        yield* TestHost.settle
        expect(brokenPlay.root.get(label).attrs?.["src"]).toBeUndefined()
        yield* brokenPlay.expect(Locator.text("AD")).toExist()
      })
    ).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestImages.layer)))
  ))

it("shows the chosen profile label and optionally hides its subtitle", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const viewPlay = yield* HtmlPlay.make(UserView, { user })
        expect(viewPlay.root.get(Locator.text("Ada L.")).tag).toBe("span")
        yield* viewPlay.expect(Locator.text("ada@example.test")).toExist()

        const compactPlay = yield* HtmlPlay.make(UserView, {
          user,
          hideSubtitle: true
        })
        yield* compactPlay.expect(Locator.text("Ada L.")).toExist()
        yield* compactPlay.expect(Locator.text("ada@example.test")).toBeAbsent()

        const pendingPlay = yield* HtmlPlay.make(UserView, { isPending: true })
        yield* pendingPlay.expect(loading).toExist()
        yield* pendingPlay.expect(Locator.text("ada@example.test")).toBeAbsent()
      })
    ).pipe(Effect.provide(TestHost.layer()))
  ))
