import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Effect } from "effect"
import type { Scope } from "effect/Scope"
import { expect, it } from "vitest"
import { UserButton } from "./components/user/user-button"

const account = HtmlLocator.role("button", { name: /^Account$/u })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const routes = {
  signInHref: "/auth/sign-in",
  signUpHref: "/auth/sign-up",
  settingsHref: "/settings/account",
  signOutHref: "/auth/sign-out"
}

function hasDecorativeIcon(node: TestHost.TestNode) {
  return (
    node.children?.some(
      (child) => child.tag === "svg" && child.attrs?.["aria-hidden"] === "true"
    ) ?? false
  )
}

const run = <A, E>(test: Effect.Effect<A, E, TestHost.TestHost | Scope>) =>
  Effect.runPromise(test.pipe(Effect.provide(TestHost.layer()), Effect.scoped))

it("offers only anonymous actions and closes from the keyboard", () =>
  run(
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(UserButton, { ...routes, size: "icon" })
      expect(play.root.get(account).attrs?.["aria-expanded"]).toBe("false")
      yield* play.keydown(account, "ArrowDown")
      expect(play.root.get(account).attrs?.["aria-expanded"]).toBe("true")
      expect(play.root.get(item("Sign In")).attrs?.["href"]).toBe(
        routes.signInHref
      )
      expect(play.root.get(item("Sign Up")).attrs?.["href"]).toBe(
        routes.signUpHref
      )
      expect(hasDecorativeIcon(play.root.get(item("Sign In")))).toBe(true)
      expect(hasDecorativeIcon(play.root.get(item("Sign Up")))).toBe(true)
      yield* play.expect(item("Settings")).toBeAbsent()
      yield* play.expect(item("Sign Out")).toBeAbsent()
      yield* play.keydown(item("Sign In"), "Escape")
      expect(play.root.get(account).attrs?.["aria-expanded"]).toBe("false")
    })
  ))

it("shows authenticated destinations and respects hidden Settings", () =>
  run(
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(UserButton, {
        ...routes,
        size: "icon",
        hideSettings: true,
        user: { name: "Ada Lovelace", email: "ada@example.test" },
        links: [
          { id: "help", label: "Help", href: "/help" },
          {
            id: "join",
            label: "Join",
            href: "/join",
            visibility: "unauthenticated"
          }
        ]
      })
      yield* play.click(account)
      expect(play.root.get(item("Help")).attrs?.["href"]).toBe("/help")
      expect(hasDecorativeIcon(play.root.get(item("Help")))).toBe(false)
      expect(hasDecorativeIcon(play.root.get(item("Sign Out")))).toBe(true)
      expect(play.root.get(item("Sign Out")).attrs?.["href"]).toBe(
        routes.signOutHref
      )
      yield* play.expect(item("Settings")).toBeAbsent()
      yield* play.expect(item("Sign Up")).toBeAbsent()
      yield* play.expect(item("Join")).toBeAbsent()
    })
  ))

it("does not open anonymous or authenticated menus while the session is unresolved", () =>
  run(
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(UserButton, {
        ...routes,
        isPending: true,
        size: "icon"
      })
      expect(play.root.get(account).attrs?.["disabled"]).toBeDefined()
      yield* play.expect(item("Sign In")).toBeAbsent()
      yield* play.expect(item("Sign Out")).toBeAbsent()
    })
  ))
