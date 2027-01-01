import {
  SignUpEmail,
  SignUpEmailDetailed,
  SignUpWithEmail,
  SignUpWithEmailDetailed
} from "@better-auth-ui/effect-ui"
import { Command } from "effect/ui"
import { Array, Redacted } from "effect"
import {
  SignUpMessage,
  DetailedSignUpMessage,
  EmailSignUpMessage,
  DetailedEmailSignUpMessage,
  type EmailSubmission,
  type ConfiguredSubmission,
  type FormFields,
  type ConfiguredFields,
  type Submitted
} from "./definition"

export const readEmailFields = (
  fields: FormFields,
  additionalFields: ConfiguredFields
): EmailSubmission => {
  const extras = Array.reduce(
    additionalFields,
    {} as globalThis.Record<string, string | boolean | null>,
    (values, { name, type }) => {
      if (type === "boolean") {
        // Native FormData omits an unchecked checkbox, even if seeded checked.
        values[name] = Object.hasOwn(fields, name) && fields[name] === "on"
      } else if (Object.hasOwn(fields, name)) {
        const value = fields[name]
        if (value !== undefined) {
          values[name] = value === "" ? null : value
        }
      }
      return values
    }
  )

  return {
    name: Redacted.make(fields["name"] ?? ""),
    email: Redacted.make(fields["email"] ?? ""),
    password: Redacted.make(fields["password"] ?? ""),
    ...(Array.isReadonlyArrayNonEmpty(Object.keys(extras)) && {
      additionalFields: Redacted.make(extras)
    })
  }
}

export const submitUsername = ({
  _tag: _,
  ...args
}: Submitted<ConfiguredSubmission>) =>
  SignUpEmail.make(args).pipe(
    Command.map((outcome) => SignUpMessage.Settled({ outcome }))
  )

export const submitDetailedUsername = ({
  _tag: _,
  ...args
}: Submitted<ConfiguredSubmission>) =>
  SignUpEmailDetailed.make(args).pipe(
    Command.map((outcome) => DetailedSignUpMessage.Settled({ outcome }))
  )

export const submitEmail = ({ _tag: _, ...args }: Submitted<EmailSubmission>) =>
  SignUpWithEmail.make(args).pipe(
    Command.map((outcome) => EmailSignUpMessage.Settled({ outcome }))
  )

export const submitDetailedEmail = ({
  _tag: _,
  ...args
}: Submitted<EmailSubmission>) =>
  SignUpWithEmailDetailed.make(args).pipe(
    Command.map((outcome) => DetailedEmailSignUpMessage.Settled({ outcome }))
  )
