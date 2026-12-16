import { localization } from "@better-auth-ui/effect-ui"
import { Locator } from "effect/ui/testing"
import { ObservePasswordStrength } from "./components/auth/password-strength-meter"
import { createAuthClient } from "better-auth/client"
import { Effect, Redacted } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { expect, it } from "vitest"
import { signInFromSettings } from "./components/auth/sign-in-with-username"
import { signUpFromSettings } from "./components/auth/sign-up"
import { exampleAuthRoot } from "./two-factor-root"

const client = createAuthClient({ baseURL: "http://127.0.0.1:9" })
const rootFor = (
  dataset: DOMStringMap,
  navigation?: Parameters<typeof exampleAuthRoot>[3]
) => exampleAuthRoot({ dataset } as HTMLElement, client, undefined, navigation)

it.each(["{}", "false"])(
  "offers only the registered localized method with username %s",
  (usernamePlugin) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          for (const enabled of [false, true]) {
            const root = rootFor({
              usernamePlugin,
              ...(enabled && {
                magicLinkOptions: JSON.stringify({
                  path: "mail-me",
                  sentPath: "ack",
                  emailAndPasswordEnabled: true,
                  localization: { magicLink: "Email Link" }
                })
              })
            })
            const component = yield* signInFromSettings.pipe(
              Effect.provide(root.settings)
            )
            const scene = yield* HtmlScene.make(component, {
              exampleLayout: true
            })
            const link = HtmlLocator.role("link", {
              name: "Continue with Email Link"
            })
            const placeholder = HtmlLocator.role("button", {
              name: "Continue with Magic Link"
            })
            const registration = yield* signUpFromSettings.pipe(
              Effect.provide(root.settings)
            )
            if (registration.mode !== "legacy")
              throw new Error(
                "Expected a registration form without a detailed command"
              )
            const signUpScene = yield* HtmlScene.make(registration.component, {
              exampleLayout: true
            })
            signUpScene
              .expectMount(
                Locator.attr("data-slot", "password-strength-meter"),
                ObservePasswordStrength({
                  copy: localization.auth,
                  minLength: 8
                })
              )
              .expectExact()
            for (const form of [scene, signUpScene]) {
              expect(form.current.emitted).toStrictEqual([])
              if (enabled)
                form
                  .expect(link)
                  .toHaveAttribute("href", "/auth/mail-me")
                  .expect(placeholder)
                  .toBeAbsent()
              else
                form
                  .expect(link)
                  .toBeAbsent()
                  .expect(placeholder)
                  .toBeDisabled()
            }
          }
        })
      )
    )
)

it("projects the host's configured provider IDs, labels, and callback", () => {
  const root = rootFor(
    {
      magicLinkOptions: JSON.stringify({
        path: "email",
        sentPath: "sent",
        emailAndPasswordEnabled: true
      })
    },
    {
      socialProviders: ["discord", { id: "custom", label: "Local identity" }],
      redirectTo: "/settings/security"
    }
  )
  expect(root.magicLink?.props).toStrictEqual({
    callbackURL: Redacted.make("/settings/security"),
    socialProviders: [
      { id: "discord", name: "Discord" },
      { id: "custom", name: "Local identity" }
    ]
  })
})

it("publishes both configured paths and password policy from the provider marker only", () => {
  expect(rootFor({}).magicLink).toBeUndefined()
  expect(
    rootFor({
      magicLinkOptions: JSON.stringify({
        path: "email-entry",
        sentPath: "email-notice",
        emailAndPasswordEnabled: false
      })
    }).magicLink
  ).toMatchObject({
    href: "/auth/email-entry",
    sentHref: "/auth/email-notice",
    fallback: true
  })
})
