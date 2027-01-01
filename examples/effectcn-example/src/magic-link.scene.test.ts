import { createQrCodeSvgData, localization } from "@better-auth-ui/core"
import { AuthSettings, RequestMagicLink } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Option, Redacted } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { TestClock } from "effect/testing"
import { expect, it } from "vitest"
import { magicLinkPlugin } from "./components/auth/magic-link-plugin"
import {
  magicLinkFromSettings,
  MagicLinkEvent
} from "./components/auth/magic-link/magic-link"
import { magicLinkSentFromSettings } from "./components/auth/magic-link/magic-link-sent"

const authClient = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const plugin = magicLinkPlugin({
  localization: { magicLinkSentTo: "Check: {{email}}" }
})
const settings = (enabled = true) =>
  AuthSettings.layer({
    authClient,
    plugins: [plugin],
    emailAndPassword: { enabled }
  })
const form = magicLinkFromSettings.pipe(Effect.map(Option.getOrThrow))
const sent = magicLinkSentFromSettings.pipe(Effect.map(Option.getOrThrow))
const card = Locator.attr("data-slot", "card")
const email = Locator.attr("name", "email")
const submit = { fields: {}, entries: [] }
const address = Redacted.make("person@gmail.com")
const callbackURL = Redacted.make("/account")

it("does not register views without the plugin", () => {
  const layer = AuthSettings.layer({ authClient })
  expect(
    Effect.runSync(magicLinkFromSettings.pipe(Effect.provide(layer)))
  ).toStrictEqual(Option.none())
  expect(
    Effect.runSync(magicLinkSentFromSettings.pipe(Effect.provide(layer)))
  ).toStrictEqual(Option.none())
})

it.each(["top", "bottom"] as const)(
  "places providers at %s around the password alternative",
  (socialPosition) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(yield* form, {
            className: "custom-card",
            socialPosition,
            socialLayout: "grid",
            socialProviders: [{ name: "Sample", href: "/provider" }],
            signInHref: "/login",
            signUpHref: "/register"
          })
          expect(scene.current.emitted).toStrictEqual([])
          const provider = "Continue with Sample"
          const entry = "EmailSend Magic LinkContinue with Password"
          const body =
            socialPosition === "top"
              ? `${provider}OR${entry}`
              : `${entry}OR${provider}`
          scene
            .expect(card)
            .toHaveText(`Sign In${body}Need to create an account? Sign Up`)
            .expect(card)
            .toHaveAttribute("class", /custom-card/u)
            .expect(email)
            .toHaveAttribute("placeholder", "m@example.com")
            .expect(Locator.attr("href", "/register"))
            .toHaveText("Sign Up")
            .expect(Locator.attr("href", "/login"))
            .toHaveText("Continue with Password")
            .expect(Locator.attr("class", /grid-cols-2/u))
            .toExist()
        })
      ).pipe(Effect.provide(settings()))
    )
)

it("renders both labeled preview actions with decorative provider marks in the default stack", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(yield* form, {
          socialProviders: [
            { id: "github", name: "GitHub" },
            { id: "google", name: "Google" }
          ]
        })
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .expect(HtmlLocator.role("button", { name: "Continue with GitHub" }))
          .toHaveText("Continue with GitHub")
          .expect(HtmlLocator.role("button", { name: "Continue with Google" }))
          .toHaveText("Continue with Google")
          .expect(Locator.attr("viewBox", "0 0 16 16"))
          .toHaveAttribute("aria-hidden", "true")
          .expect(Locator.attr("class", /gap-3 flex flex-col/u))
          .toExist()
      })
    ).pipe(Effect.provide(settings()))
  ))

it.each([3, 4])(
  "uses the configured action count for auto layout (%s)",
  (count) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const ids = ["github", "google", "discord", "microsoft"].slice(
            0,
            count
          )
          const scene = yield* HtmlScene.make(yield* form, {
            socialProviders: ids.map((id) => ({ id, name: id }))
          })
          expect(scene.current.emitted).toStrictEqual([])
          scene
            .expect(
              HtmlLocator.role("button", {
                name: count < 4 ? "Continue with github" : "github"
              })
            )
            .toExist()
            .expect(
              Locator.attr(
                "class",
                count < 4 ? /gap-3 flex flex-col/u : /flex-row flex-wrap/u
              )
            )
            .toExist()
        })
      ).pipe(Effect.provide(settings()))
    )
)

it("validates locally, guards the pending request, retries inline and emits only the acknowledged address", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const callbacks = {
          callbackURL,
          newUserCallbackURL: Redacted.make("/welcome"),
          errorCallbackURL: Redacted.make("/retry")
        }
        const scene = yield* HtmlScene.make(yield* form, callbacks)
        const root = Locator.tag("form")
        const alert = HtmlLocator.role("alert")
        scene
          .fire(root, "submit", submit)
          .expectExact()
          .expect(alert)
          .toHaveText(localization.auth.fieldRequired)
          .fire(email, "input", { value: "invalid" })
          .fire(root, "submit", submit)
          .expectExact()
          .expect(alert)
          .toHaveText(localization.auth.invalidEmail)
        scene
          .fire(email, "input", { value: Redacted.value(address) })
          .fire(root, "submit", submit)
          .keepPending(RequestMagicLink)
          .expect(email)
          .toBeDisabled()
          .fire(root, "submit", submit)
          .expectExact(RequestMagicLink.make({ email: address, ...callbacks }))
          .resolve(RequestMagicLink, "Unavailable")
          .expect(alert)
          .toHaveText(localization.errors.generic)
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(root, "submit", submit)
          .resolve(RequestMagicLink, "Acknowledged")
          .emitted(MagicLinkEvent.RequestAcknowledged({ email: address }))
          .expectExact()
      })
    ).pipe(Effect.provide(settings()))
  ))

it("omits both password-auth links when disabled and distinguishes cold and addressed sent views", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const entryScene = yield* HtmlScene.make(yield* form, {})
        entryScene.expect(HtmlLocator.role("link")).toBeAbsent()
        expect(entryScene.current.emitted).toStrictEqual([])
        const scene = yield* HtmlScene.make(yield* sent, {})
        scene
          .expect(HtmlLocator.role("status"))
          .toHaveText("Check your email for the magic link")
          .expect(HtmlLocator.role("link"))
          .toBeAbsent()
          .props({ email: Redacted.make("a$&b@example.test") })
          .expect(HtmlLocator.role("status"))
          .toHaveText("Check: a$&b@example.test")
          .expect(HtmlLocator.role("link"))
          .toBeAbsent()
      })
    ).pipe(Effect.provide(settings(false)))
  ))

it("opens only the known inbox URL and reveals its QR on focus or hover", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(yield* sent, {
          email: address,
          signUpHref: "/register"
        })
        const link = HtmlLocator.role("link", { name: "Open Gmail" })
        const url = "https://mail.google.com/mail/"
        const qr = Locator.attr("d", createQrCodeSvgData(url).path)
        yield* play
          .expect(Locator.attr("href", "/register"))
          .toHaveText("Sign Up")
        yield* play.expect(link).toHaveAttributes({
          href: url,
          target: "_blank",
          rel: "noopener noreferrer"
        })
        yield* play.expect(qr).toBeAbsent()
        yield* play.focus(link)
        yield* play.expect(qr).toExist()
        yield* play.blur(link)
        yield* play.expect(qr).toBeAbsent()
        yield* play.fire(link, "pointerenter", { pointerType: "mouse" })
        yield* TestClock.adjust(600)
        expect(yield* Effect.exit(play.expect(qr).toExist())).toMatchObject({
          _tag: "Success"
        })
      })
    ).pipe(
      Effect.provide(settings()),
      Effect.provide(TestHost.layer()),
      Effect.provide(TestClock.layer())
    )
  ))
