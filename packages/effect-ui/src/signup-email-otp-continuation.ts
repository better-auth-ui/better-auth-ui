import { Effect, type Layer, Schema } from "effect"
import { Command } from "effect/ui"
import { outcomeCase, withOutcomeCases } from "./outcome-schema"
import {
  SignUpEmail,
  usernameLayer,
  emailLayer,
  SignUpWithEmail,
  signUpWithEmailInput,
  type SignUpClient,
  signUpInput,
  SignUpOutcome
} from "./sign-up-email"

import type { AdditionalField } from "@better-auth-ui/core"
import { makeSignUpFieldAdmission } from "./sign-up-fields"

const offer = outcomeCase("OfferManualVerification", {})
export const SignUpEmailOtpContinuationOutcome = withOutcomeCases(
  Schema.Union([SignUpOutcome, offer.member]),
  { ...SignUpOutcome.cases, OfferManualVerification: offer.constructor }
)

export class SignUpEmailOtpContinuation extends Command.Service<SignUpEmailOtpContinuation>()(
  "auth/SignUpEmailOtpContinuation",
  { args: signUpInput.fields, success: SignUpEmailOtpContinuationOutcome }
) {}

export class SignUpWithEmailOtpContinuation extends Command.Service<SignUpWithEmailOtpContinuation>()(
  "auth/SignUpWithEmailOtpContinuation",
  {
    args: signUpWithEmailInput.fields,
    success: SignUpEmailOtpContinuationOutcome
  }
) {}

const isVerificationCandidate = Schema.is(
  Schema.Struct({
    token: Schema.Null,
    redirect: Schema.optionalKey(Schema.Literal(false)),
    twoFactorRedirect: Schema.optionalKey(Schema.Literal(false)),
    user: Schema.Struct({
      id: Schema.String.check(Schema.isPattern(/\S/u)),
      email: Schema.String.check(Schema.isPattern(/^\s*[^\s@]+@[^\s@]+\s*$/u)),
      emailVerified: Schema.Literal(false)
    })
  })
)

type HostPolicy = { readonly requireEmailVerification: boolean }

function observeRegistration<Fields extends { email: string }>(
  client: SignUpClient<Fields>,
  policy: HostPolicy | undefined,
  register: (
    observed: SignUpClient<Fields>
  ) => Effect.Effect<typeof SignUpOutcome.Type>
) {
  return Effect.gen(function* () {
    const observation = {
      nonRedirectSuccess: false,
      offerVerification: false
    }
    const observed: SignUpClient<Fields> = {
      getSession: (options) => client.getSession(options),
      signUp: {
        async email(options) {
          const reply = await client.signUp.email({
            ...options,
            fetchOptions: {
              ...options.fetchOptions,
              onSuccess(context: { data: unknown; response?: Response }) {
                options.fetchOptions.onSuccess(context)
                observation.nonRedirectSuccess =
                  context.response?.status === 200 &&
                  !context.response.redirected
              }
            }
          })
          observation.offerVerification =
            policy?.requireEmailVerification === true &&
            observation.nonRedirectSuccess &&
            reply.error === null &&
            isVerificationCandidate(reply.data) &&
            reply.data.user.email.trim().toLowerCase() === options.email
          return reply
        }
      }
    }

    const outcome = yield* register(observed)
    return observation.offerVerification &&
      SignUpOutcome.isAnyOf(["Unconfirmed"])(outcome)
      ? offer.constructor.make({})
      : outcome
  })
}

/** Username-enabled signup. The matching host supplies the policy and field descriptors. */
export function signUpEmailOtpContinuationLayer(
  client: Parameters<typeof usernameLayer>[0],
  policy?: HostPolicy,
  fields: readonly AdditionalField[] = []
): Layer.Layer<SignUpEmailOtpContinuation> {
  const admit = makeSignUpFieldAdmission(fields)
  return SignUpEmailOtpContinuation.toLayer((args) =>
    observeRegistration(client, policy, (observed) =>
      SignUpEmail.make(args).effect.pipe(
        Effect.provide(usernameLayer(observed, admit))
      )
    )
  )
}

/** Plain email signup; never manufactures a username or required field value. */
export function signUpWithEmailOtpContinuationLayer(
  client: Parameters<typeof emailLayer>[0],
  policy?: HostPolicy,
  fields: readonly AdditionalField[] = []
): Layer.Layer<SignUpWithEmailOtpContinuation> {
  const admit = makeSignUpFieldAdmission(fields)
  return SignUpWithEmailOtpContinuation.toLayer((args) =>
    observeRegistration(client, policy, (observed) =>
      SignUpWithEmail.make(args).effect.pipe(
        Effect.provide(emailLayer(observed, admit))
      )
    )
  )
}
