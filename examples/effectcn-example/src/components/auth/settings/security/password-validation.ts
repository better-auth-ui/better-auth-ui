import {
  localization,
  validateMatchingValue,
  validateStringLength
} from "@better-auth-ui/core"
import { Schema, Stream } from "effect"
import { Mount } from "effect/ui"

const { auth } = localization
export const PasswordFieldSchema = Schema.Literals([
  "currentPassword",
  "newPassword",
  "confirmPassword"
])
export type PasswordField = typeof PasswordFieldSchema.Type
export const PasswordIssues = Schema.Struct({
  currentPassword: Schema.String,
  newPassword: Schema.String,
  confirmPassword: Schema.String
})
export const clearIssues = {
  currentPassword: "",
  newPassword: "",
  confirmPassword: ""
}

const PasswordPolicySchema = Schema.Struct({
  confirmPassword: Schema.Boolean,
  minLength: Schema.Number,
  maxLength: Schema.Number
})
type PasswordPolicy = typeof PasswordPolicySchema.Type

export function passwordIssues(
  fields: Readonly<Record<string, string>>,
  policy: PasswordPolicy
) {
  const current = fields["currentPassword"] ?? ""
  const next = fields["newPassword"] ?? ""
  const confirmation = fields["confirmPassword"] ?? ""
  const lengthOptions = {
    requiredMessage: auth.fieldRequired,
    minLength: policy.minLength,
    minLengthMessage: auth.tooShort.replace(
      "{{min}}",
      String(policy.minLength)
    ),
    maxLength: policy.maxLength,
    maxLengthMessage: auth.tooLong.replace("{{max}}", String(policy.maxLength))
  }
  const confirmationIssue =
    policy.confirmPassword &&
    (validateStringLength(confirmation, lengthOptions) ??
      validateMatchingValue(confirmation, next, auth.passwordsDoNotMatch))
  return {
    currentPassword:
      validateStringLength(current, { requiredMessage: auth.fieldRequired })
        ?.message ?? "",
    newPassword: validateStringLength(next, lengthOptions)?.message ?? "",
    confirmPassword: confirmationIssue ? confirmationIssue.message : ""
  }
}

const isPasswordField = Schema.is(PasswordFieldSchema)

// Read both inputs only in the DOM so changing the new password can revalidate confirmation without logging either value.
export const ObservePasswordValidation = Mount.makeStream(
  "ObserveSecurityPasswordValidation",
  { args: { policy: PasswordPolicySchema } },
  (form: HTMLFormElement, { policy }) => {
    const read = (name: PasswordField) => {
      const input = form.elements.namedItem(name)
      return input instanceof HTMLInputElement ? input.value : ""
    }
    return Stream.fromEventListener<Event>(form, "input").pipe(
      Stream.flatMap(({ target }) => {
        if (
          !(target instanceof HTMLInputElement) ||
          !isPasswordField(target.name)
        )
          return Stream.empty
        const confirmation = read("confirmPassword")
        const issues = passwordIssues(
          {
            currentPassword: read("currentPassword"),
            newPassword: read("newPassword"),
            confirmPassword: confirmation
          },
          policy
        )
        return Stream.succeed({
          field: target.name,
          issues,
          hasConfirmation: confirmation !== ""
        })
      })
    )
  }
)
