import {
  SignInEmail,
  type SignInOutcome,
  SignInUsername
} from "@better-auth-ui/effect-ui"
import { Match, Redacted } from "effect"
import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { passwordInput, SignInMessage } from "./definition"

type Submit = {
  readonly email: Redacted.Redacted
  readonly password: Redacted.Redacted
  readonly rememberMe: boolean
}

type SignInCompletion =
  | typeof SignInMessage.cases.Accepted.Type
  | typeof SignInMessage.cases.ChallengeRequired.Type
  | typeof SignInMessage.cases.Rejected.Type

export type SubmitSignIn<R> = (
  args: Submit
) => Command.Issued<SignInCompletion, R, never, "Effect">

function signInCompletion(
  outcome: typeof SignInOutcome.Type,
  credentialFailure: "credentials" | "usernameCredentials" = "credentials"
): SignInCompletion {
  return Match.valueTags(outcome, {
    Accepted: () => SignInMessage.Accepted(),
    ChallengeRequired: ({ methods }) =>
      SignInMessage.ChallengeRequired({ methods }),
    Rejected: ({ reason }) =>
      SignInMessage.Rejected({
        reason: reason === "credentials" ? credentialFailure : reason
      })
  })
}

export const submitEmail: SubmitSignIn<SignInEmail> = (args) =>
  SignInEmail.make(args).pipe(
    Command.map((outcome) => signInCompletion(outcome))
  )

export const submitUsernameOrEmail: SubmitSignIn<
  SignInEmail | SignInUsername
> = ({ email, password, rememberMe }) =>
  Redacted.value(email).includes("@")
    ? SignInEmail.make({ email, password, rememberMe }).pipe(
        Command.map((outcome) => signInCompletion(outcome))
      )
    : SignInUsername.make({ username: email, password, rememberMe }).pipe(
        Command.map((outcome) =>
          signInCompletion(outcome, "usernameCredentials")
        )
      )

export const focusPassword = () =>
  HtmlCommand.focus(passwordInput, () => SignInMessage.SettledPasswordFocus())
