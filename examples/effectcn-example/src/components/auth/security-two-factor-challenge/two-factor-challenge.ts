import { twoFactorPlugin } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { twoFactorClient } from "better-auth/client/plugins"
import { Effect, Queue, Schema, Stream } from "effect"
import { Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { mountChallengeCard } from "./challenge-card"

const props = {
  localization: Schema.optionalKey(twoFactorPlugin.Localization),
  methods: Schema.Array(Schema.Literals(["totp", "otp", "backup-code"])),
  codeLength: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
  trustDevice: Schema.optionalKey(Schema.Boolean),
  signInPath: Schema.String
}
const Props = Schema.Struct(props)
const ChallengeEvent = UiSchema.TaggedEnum({
  Ended: { abandoned: Schema.Boolean },
  Confirmed: {}
})

function mountVerifiedChallenge(
  root: HTMLElement,
  {
    methods,
    localization,
    signInPath,
    codeLength = 6,
    trustDevice = true
  }: typeof Props.Type,
  notify: (event: typeof ChallengeEvent.Type) => void
) {
  const client = createAuthClient({ plugins: [twoFactorClient()] })
  type VerifyParams = {
    readonly code: string
    readonly trustDevice?: boolean
    readonly fetchOptions: {
      readonly signal: AbortSignal
      readonly redirect: "error"
    }
  }
  const verify = {
    totp: (params: VerifyParams) => client.twoFactor.verifyTotp(params),
    otp: (params: VerifyParams) => client.twoFactor.verifyOtp(params),
    "backup-code": (params: VerifyParams) =>
      client.twoFactor.verifyBackupCode(params)
  }

  return mountChallengeCard(root, methods, {
    signInPath,
    ...(localization && { localization }),
    codeLength,
    trustDevice,
    async sendEmail(signal) {
      const { data, error } = await client.twoFactor.sendOtp({
        fetchOptions: { signal, redirect: "error" }
      })
      return !error && data.status
    },
    async verify(method, code, signal, trusted) {
      const params: VerifyParams = {
        code,
        ...(trusted && { trustDevice: true }),
        fetchOptions: { signal, redirect: "error" }
      }
      const { data, error } = await verify[method](params)
      if (error) return "invalid"

      // The provider consumes the challenge on successful verification. Do not
      // retry a consumed code if the corresponding session cannot be confirmed.
      notify(ChallengeEvent.Ended({ abandoned: false }))
      const user: unknown = data.user
      if (
        !user ||
        typeof user !== "object" ||
        !("id" in user) ||
        typeof user.id !== "string" ||
        !user.id
      ) {
        return "unconfirmed"
      }

      const userId = user.id

      try {
        const live = await client.getSession({
          query: { disableCookieCache: true },
          fetchOptions: { signal, cache: "no-store", redirect: "error" }
        })
        if (live.error || !live.data) return "unconfirmed"
        return live.data.user.id === userId &&
          live.data.session.userId === userId
          ? "verified"
          : "unconfirmed"
      } catch {
        return "unconfirmed"
      }
    },
    confirmed() {
      notify(ChallengeEvent.Confirmed())
    },
    abandon() {
      notify(ChallengeEvent.Ended({ abandoned: true }))
    }
  })
}

const Listen = Mount.makeStream(
  "ListenTwoFactorChallenge",
  { args: props },
  (root: HTMLElement, options) =>
    Stream.callback<typeof ChallengeEvent.Type>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const dispose = mountVerifiedChallenge(root, options, (event) => {
            Queue.offerUnsafe(queue, event)
          })
          window.addEventListener("pagehide", dispose, { once: true })
          return () => {
            window.removeEventListener("pagehide", dispose)
            dispose()
          }
        }),
        (dispose) => Effect.sync(dispose)
      )
    )
)

export const TwoFactorChallenge = Html.component({
  name: "TwoFactorChallenge",
  props: Props,
  model: Schema.Null,
  message: ChallengeEvent,
  events: ChallengeEvent,
  restore: false
}).make({
  init: () => null,
  update: {
    Ended: ($, { abandoned }) => $.emit(ChallengeEvent.Ended({ abandoned })),
    Confirmed: ($) => $.emit(ChallengeEvent.Confirmed())
  },
  view: (h) => h.div.class("w-full max-w-sm").onMount(Listen(h.props))
})
