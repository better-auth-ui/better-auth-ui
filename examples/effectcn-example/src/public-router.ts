import { OneTapChallengeContinuation } from "./components/auth/one-tap"
import { forgotOtpHref } from "./email-otp-flow-layers"
import {
  emailCodeEntryFor,
  magicLinkForRoot,
  openMagicLinkSent
} from "./mount-magic-link"
import { emailOtpForRoot } from "./mount-email-otp"
import { phoneSignInForRoot } from "./mount-phone-number"
import { continueTwoFactorSignIn } from "./two-factor-continuation"
import type { ExampleAuthRoot, createExampleClient } from "./two-factor-root"
import {
  AuthSettings,
  signInEmailLayer,
  TwoFactorMethods,
  signInUsernameLayer,
  SignUpEmailDetailed,
  SignUpWithEmailDetailed
} from "@better-auth-ui/effect-ui"
import { Head, Route, Router, UiSchema } from "effect/ui"
import { BrowserHost, BrowserRouter, Html } from "effect/ui/html"
import { Effect, Layer, Option, Schema } from "effect"
import { redirectAfterSignIn } from "./auth-redirect"
import { createSignInFlow } from "./mount-email-otp-flows"
import { UserButton } from "./components/user/user-button"
import type { ExampleThemes } from "./example-user-menu"
import {
  isPublicNavigationPath,
  publicNavigationMeta,
  publicSignInPath as signInPath,
  publicSignUpPath as signUpPath
} from "./public-navigation-meta"
import {
  openManualVerification,
  signupOfferForRoot
} from "./signup-email-otp-offer"
import { toaster } from "./components/ui/toaster"
import { RoutedSignUp, routedOfferForm } from "./routed-sign-up"

const PublicRoute = Route.union({
  Home: Route.make("/"),
  SignIn: Route.make(signInPath),
  SignUp: Route.make(signUpPath)
})

// Admit only the public, undecorated routes. Query/callback URLs and protected
// pages continue through the browser and server, not this client-side shell.
const publicRoutes = (redirectSignUp: boolean): Route.AnyUnion => ({
  parse: (url) =>
    isPublicNavigationPath(url) && !(redirectSignUp && url === signUpPath)
      ? PublicRoute.parse(url)
      : Option.none(),
  resolve: (url) =>
    isPublicNavigationPath(url) && !(redirectSignUp && url === signUpPath)
      ? PublicRoute.resolve(url)
      : Option.none(),
  print: PublicRoute.print,
  printPath: PublicRoute.printPath,
  catchAll: PublicRoute.catchAll,
  base: PublicRoute.base,
  setBase: PublicRoute.setBase
})

export function hasPublicNavigation(head: HTMLHeadElement, url: URL) {
  const { name, content } = publicNavigationMeta
  return (
    isPublicNavigationPath(url.href.slice(url.origin.length)) &&
    head.querySelector(`meta[name="${name}"][content="${content}"]`) !== null
  )
}

const ThemeValue = Schema.Literals(["system", "light", "dark"])

const manualOffer = { email: Schema.Redacted(Schema.String) }
const Event = UiSchema.TaggedEnum({
  MagicLinkAcknowledged: manualOffer,
  ManualVerificationOffered: manualOffer,
  SignedIn: {},
  ChallengeRequired: { methods: TwoFactorMethods },
  AcceptedSignUp: {},
  ThemeChanged: { theme: ThemeValue }
})

const Message = UiSchema.TaggedEnum({
  MagicLinkAcknowledged: manualOffer,
  ManualVerificationOffered: manualOffer,
  Routed: { route: PublicRoute },
  SignedIn: {},
  ChallengeRequired: { methods: TwoFactorMethods },
  AcceptedSignUp: {},
  ChangedTheme: { theme: ThemeValue }
})

const publicPageFromSettings = (
  root: ExampleAuthRoot,
  container: HTMLElement
) =>
  Effect.gen(function* () {
    const { usernameOptions, phoneNumber, guestLabel } = root
    const settings = yield* AuthSettings
    const emailCodeEntry = emailCodeEntryFor(settings)
    const launcherProps =
      container.dataset["exampleLauncher"] === "true"
        ? { githubEnabled: container.dataset["github"] === "true" }
        : {}
    const offer = signupOfferForRoot(settings, container)
    const OfferForm = offer && routedOfferForm(offer.routed)
    const SignIn = yield* createSignInFlow(
      container.dataset["exampleLauncher"] === "true"
    )
    const fallback = phoneNumber?.fallback
      ? yield* phoneSignInForRoot(root)
      : Option.none()
    const maybeEmailFallback =
      root.emailOtp?.fallback && Option.isNone(fallback)
        ? yield* emailOtpForRoot(root)
        : Option.none()
    const maybeMagicFallback =
      root.magicLink?.fallback &&
      Option.isNone(fallback) &&
      Option.isNone(maybeEmailFallback)
        ? yield* magicLinkForRoot(root)
        : Option.none()
    return Html.component({
      name: "PublicPage",
      props: Schema.Struct({ route: PublicRoute, theme: ThemeValue }),
      model: PublicRoute,
      message: Message,
      events: Event
    }).make({
      init: ({ props }) => props.route,
      update: {
        Routed: (_, { route }) => route,
        MagicLinkAcknowledged: ($, { email }) =>
          $.emit(Event.MagicLinkAcknowledged({ email })),

        ChallengeRequired: ($, { methods }) =>
          $.emit(Event.ChallengeRequired({ methods })),
        SignedIn: ($) => $.emit(Event.SignedIn()),

        AcceptedSignUp: ($) => $.emit(Event.AcceptedSignUp()),
        ManualVerificationOffered: ($, { email }) =>
          $.emit(Event.ManualVerificationOffered({ email })),

        ChangedTheme: ($, { theme }) => $.emit(Event.ThemeChanged({ theme }))
      },
      subscriptions: ({ model }) => [
        Router.subscription(PublicRoute, model, (route) =>
          Message.Routed({ route })
        )
      ],
      head: ({ model }) => [
        Head.title(
          PublicRoute.match(model, {
            Home: () => "EffectCN Example",
            SignIn: () => "Sign In · EffectCN Example",
            SignUp: () => "Sign Up · EffectCN Example"
          })
        )
      ],
      view: (h, model) =>
        PublicRoute.match(model, {
          Home: () =>
            UserButton(h, {
              props: {
                signInHref: signInPath,
                signUpHref: signUpPath,
                theme: h.props.theme
              },
              onEmit: {
                ThemeChanged: ({ theme }) => Message.ChangedTheme({ theme })
              }
            }),
          SignIn: () => {
            if (Option.isSome(maybeMagicFallback))
              return maybeMagicFallback.value(h, {
                props: root.magicLink?.props ?? {},
                onEmit: {
                  SignedIn: () => Message.SignedIn(),
                  RequestAcknowledged: ({ email }) =>
                    Message.MagicLinkAcknowledged({ email })
                }
              })
            if (Option.isSome(maybeEmailFallback)) {
              return maybeEmailFallback.value(h, {
                props: root.emailOtp?.props ?? {},
                onEmit: { SignedIn: () => Message.SignedIn() }
              })
            }
            return Option.isSome(fallback)
              ? fallback.value(h, {
                  props: {},
                  onEmit: {
                    SignedIn: () => Message.SignedIn(),
                    ChallengeRequired: ({ methods }) =>
                      Message.ChallengeRequired({ methods })
                  }
                })
              : SignIn(h, {
                  props: {
                    ...launcherProps,
                    exampleLayout: true,
                    signUpHref: signUpPath,
                    recoveryHref: root.emailOtpFlows?.recovery
                      ? forgotOtpHref
                      : undefined,
                    phoneNumberHref: phoneNumber?.signInHref
                  },
                  onEmit: {
                    SignedIn: () => Message.SignedIn(),
                    ChallengeRequired: ({ methods }) =>
                      Message.ChallengeRequired({ methods })
                  }
                })
          },
          SignUp: () => {
            const props = {
              signInHref: signInPath,
              ...launcherProps,
              magicEntry: root.magicLink,
              emailCodeEntry,
              ...(guestLabel !== undefined && { guestLabel }),
              ...(usernameOptions && { usernameOptions })
            }
            const onEmit = {
              SignedIn: () => Message.SignedIn(),
              Accepted: () => Message.AcceptedSignUp(),
              GuestSignedIn: () => Message.SignedIn()
            }
            return OfferForm
              ? toaster(h, () =>
                  OfferForm(h, {
                    props,
                    onEmit: {
                      ...onEmit,
                      ManualVerificationOffered: ({ email }) =>
                        Message.ManualVerificationOffered({ email })
                    }
                  })
                )
              : RoutedSignUp(h, { props, onEmit })
          }
        })
    })
  })

export function mountPublicNavigation(
  container: HTMLElement,
  themes: ExampleThemes,
  authRoot: ExampleAuthRoot,
  client: ReturnType<typeof createExampleClient>
) {
  const navigation = Effect.gen(function* () {
    const { route } = yield* Router.props(PublicRoute)
    const PublicPage = yield* publicPageFromSettings(authRoot, container)

    const page = yield* BrowserHost.mountEffect(
      PublicPage,
      { route, theme: themes.getTheme() },
      container,
      {
        onEmit: Event.match({
          MagicLinkAcknowledged: ({ email }) => {
            if (authRoot.magicLink)
              openMagicLinkSent(authRoot.magicLink.sentHref, email)
          },
          ManualVerificationOffered: openManualVerification,
          ThemeChanged: ({ theme }) => {
            themes.setTheme(theme)
          },
          ChallengeRequired: ({ methods }) => {
            continueTwoFactorSignIn(
              container,
              authRoot,
              methods,
              new URL(window.location.href),
              true
            )
          },
          SignedIn: () => {
            window.location.assign(
              redirectAfterSignIn(new URL(window.location.href), true)
            )
          },
          AcceptedSignUp: () => {
            window.location.assign("/settings/account")
          }
        })
      }
    )

    const unsubscribe = themes.subscribe((theme) => {
      page.setProps({ route, theme })
    })
    yield* Effect.addFinalizer(() => Effect.sync(unsubscribe))
    yield* Effect.never
  })

  Effect.runFork(
    navigation.pipe(
      Effect.provide(
        Layer.mergeAll(
          authRoot.settings,
          authRoot.guestLayer,
          Layer.succeed(OneTapChallengeContinuation, (methods) => {
            continueTwoFactorSignIn(
              container,
              authRoot,
              methods,
              new URL(window.location.href),
              true
            )
          }),
          BrowserRouter.layer({
            routes: publicRoutes(!!authRoot.magicLink?.fallback)
          }),
          signInEmailLayer(client),
          signInUsernameLayer(client),
          Layer.merge(
            SignUpEmailDetailed.layerWithAdditionalFields,
            SignUpWithEmailDetailed.layerWithAdditionalFields
          ).pipe(Layer.provide(authRoot.settings))
        )
      ),
      Effect.scoped
    )
  )
}
