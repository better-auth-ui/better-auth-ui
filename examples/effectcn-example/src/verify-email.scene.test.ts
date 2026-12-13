import { createQrCodeSvgData } from "@better-auth-ui/core"
import { SendVerificationEmail } from "@better-auth-ui/effect-ui"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Locator, Story, TestHost } from "effect/ui/testing"
import { TestClock } from "effect/testing"
import { Effect } from "effect"
import { expect, it } from "vitest"
import {
  VerifyEmail,
  VerifyEmailMessage as Message
} from "./components/auth/verify-email"

const card = Locator.attr("data-slot", "card")
const signIn = HtmlLocator.role("link", { name: "Sign In" })
const openInbox = HtmlLocator.role("link", { name: "Open Gmail" })
const tooltip = HtmlLocator.role("tooltip")
const alert = HtmlLocator.role("alert")
const resend = HtmlLocator.role("button", { name: "Resend" })

const countdown = (seconds: number) =>
  HtmlLocator.role("button", { name: `Resend in ${seconds}s` })
const inboxUrl = "https://mail.google.com/mail/"
const unexpectedResend = SendVerificationEmail.toLayer(() =>
  Effect.die("Unexpected automatic resend")
)

it("shows the canonical card and fixed sign-in footer without pending verification", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(VerifyEmail, {})
        scene
          .expect(card)
          .toHaveText(
            "Verify EmailCheck your email for a verification linkAlready verified your email? Sign In"
          )
        scene
          .expect(HtmlLocator.role("heading", { name: "Verify Email" }))
          .toHaveAttribute("class", /text-xl.*font-semibold/u)
          .expect(signIn)
          .toHaveAttributes({
            href: "/auth/sign-in",
            class: /underline underline-offset-4/u
          })
          .expect(HtmlLocator.role("textbox"))
          .toBeAbsent()
          .expect(HtmlLocator.role("button"))
          .toBeAbsent()
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .props({ className: "custom-card", inboxDomain: "gmail.com" })
          .expect(card)
          .toHaveAttribute("class", /w-full max-w-sm custom-card/u)
          .expect(openInbox)
          .toBeAbsent()
          .expectExact()
      })
    )
  ))

it("shows the provider and outline countdown in order and reveals the provider QR on focus or hover", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(VerifyEmail, {
          pending: true,
          inboxDomain: " GMAIL.COM "
        })

        yield* play
          .expect(card)
          .toHaveText(
            /Check your email.*Open Gmail.*Resend in 60s.*Already verified your email\? Sign In/u
          )
        yield* play.expect(openInbox).toHaveAttributes({
          href: inboxUrl,
          target: "_blank",
          rel: "noopener noreferrer",
          "aria-describedby": /.+/u
        })
        yield* play.expect(countdown(60)).toBeDisabled()
        yield* play.expect(countdown(60)).toHaveAttributes({
          type: "button",
          class: /\bborder-input\b/u
        })

        const qr = Locator.attr("d", createQrCodeSvgData(inboxUrl).path)
        yield* play.expect(tooltip).toBeAbsent()
        yield* play.focus(openInbox)
        yield* play
          .expect(tooltip)
          .toHaveText("Scan to open Gmail on your phone")
        yield* play.expect(qr).toExist()

        yield* play.blur(openInbox)
        yield* play.expect(tooltip).toBeAbsent()

        yield* play.fire(openInbox, "pointerenter", { pointerType: "mouse" })
        yield* TestClock.adjust(600)
        yield* play
          .expect(tooltip)
          .toHaveText("Scan to open Gmail on your phone")
        expect(yield* Effect.exit(play.expect(qr).toExist())).toMatchObject({
          _tag: "Success"
        })
      })
    ).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(TestClock.layer()),
      Effect.provide(unexpectedResend)
    )
  ))

it.each([
  ["godaddy.com", "GoDaddy", "https://sso.godaddy.com/?realm=pass&app=email"],
  [
    "rogers.com",
    "Rogers Email",
    "https://rogersmembercentre.com/rmcapp/remc.html#/signin"
  ]
] as const)(
  "preserves the curated inbox URL and QR for %s",
  (inboxDomain, name, url) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const play = yield* HtmlPlay.make(VerifyEmail, {
            pending: true,
            inboxDomain
          })
          const link = HtmlLocator.role("link", { name: `Open ${name}` })
          yield* play.expect(link).toHaveAttribute("href", url)
          yield* play.focus(link)
          const qr = Locator.attr("d", createQrCodeSvgData(url).path)
          expect(yield* Effect.exit(play.expect(qr).toExist())).toMatchObject({
            _tag: "Success"
          })
        })
      ).pipe(
        Effect.provide(TestHost.layer()),
        Effect.provide(TestClock.layer()),
        Effect.provide(unexpectedResend)
      )
    )
)

it.each([
  undefined,
  "example.test",
  "person@gmail.com",
  "https://gmail.com",
  "gmail.com?recipient=person"
])("still offers resend but no inbox or QR for domain hint %s", (inboxDomain) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(VerifyEmail, {
          pending: true,
          ...(inboxDomain === undefined ? {} : { inboxDomain })
        })
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .expect(Locator.attr("target", "_blank"))
          .toBeAbsent()
          .expect(tooltip)
          .toBeAbsent()
          .expect(Locator.tag("svg"))
          .toBeAbsent()
          .expect(countdown(60))
          .toBeDisabled()
          .expectExact()
      })
    )
  )
)

it("guards explicit sends, permits an unconfirmed retry, and restarts cooldown on acknowledgement", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(VerifyEmail, { pending: true })
        scene.expectExact()
        for (let i = 0; i < 60; i++) {
          scene.subscription("cooldown", Message.CooldownTicked())
        }
        scene
          .expect(resend)
          .toBeDisabled(false)
          .click(resend)
          .expectExact(SendVerificationEmail.make())
          .expect(resend)
          .toHaveAttribute("aria-disabled", "true")
          .keepPending(SendVerificationEmail)
          .fire(resend, "click", {})
          .expectIgnored()
          .resolve(SendVerificationEmail, "unconfirmed")
          .expect(alert)
          .toHaveText("Could not confirm the link request.")
          .expect(resend)
          .toBeDisabled(false)
          .click(resend)
          .expectExact(SendVerificationEmail.make())
          .resolve(SendVerificationEmail, "acknowledged")
          .expect(alert)
          .toBeAbsent()
          .expect(countdown(60))
          .toBeDisabled()
          .expect(HtmlLocator.role("status"))
          .toBeAbsent()
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("rejects direct requests while hidden, on cooldown, or already sending", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const story = yield* Story.make(VerifyEmail, { pending: false })
        const request = Message.ResendRequested()
        story.expectExact().send(request).expectExact()
        story.props({ pending: true }).send(request).expectExact()
        for (let i = 0; i < 60; i++) {
          story.subscription("cooldown", Message.CooldownTicked())
        }
        story.props({ pending: false }).send(request).expectExact()
        story
          .props({ pending: true })
          .send(request)
          .keepPending(SendVerificationEmail)
          .send(request)
          .expectExact(SendVerificationEmail.make())
          .resolve(SendVerificationEmail, "acknowledged")
          .send(request)
          .expectExact()
        expect(story.current.emitted).toStrictEqual([])
      })
    )
  ))

it("uses one scoped clock, with no immediate tick and no sleep at zero or after unmount", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const clock = yield* TestClock.testClockWith(Effect.succeed)

      yield* Effect.scoped(
        Effect.gen(function* () {
          const root = yield* TestHost.mount(VerifyEmail, { pending: true })
          yield* TestHost.settle
          expect(root.query(countdown(60))).toBeDefined()

          yield* TestClock.adjust(999)
          expect(root.query(countdown(60))).toBeDefined()
          yield* TestClock.adjust(1)
          expect(root.query(countdown(59))).toBeDefined()

          yield* TestClock.adjust("58 seconds")
          expect(root.query(countdown(1))).toBeDefined()
          yield* TestClock.adjust("1 second")
          expect(root.query(resend)).toBeDefined()
          expect(clock.stateUnsafe().sleeps).toHaveLength(0)
        })
      )

      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* TestHost.mount(VerifyEmail, { pending: true })
          yield* TestHost.settle
          expect(clock.stateUnsafe().sleeps).toHaveLength(1)
        })
      )

      expect(clock.stateUnsafe().sleeps).toHaveLength(0)
    }).pipe(
      Effect.provide(TestHost.layer()),
      Effect.provide(TestClock.layer()),
      Effect.provide(unexpectedResend)
    )
  ))
