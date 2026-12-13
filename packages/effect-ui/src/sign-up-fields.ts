import {
  type AdditionalField,
  validateAdditionalFieldRequired
} from "@better-auth-ui/core"
import { Array, Option, pipe, Redacted, Schema } from "effect"

const signUpFieldValues = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Boolean, Schema.Null])
)

export type SignUpFieldValues = typeof signUpFieldValues.Type

export const optionalSignUpFieldValues = Schema.optionalKey(
  Schema.Redacted(signUpFieldValues)
)

// Built-in user/session, authority and Better Auth transport names cannot
// become additional fields, even if a UI descriptor opts them in.
const reservedNames = new Set([
  ...Array.map(Object.getOwnPropertyNames(Object.prototype), (name) =>
    name.toLowerCase()
  ),
  "prototype",
  "id",
  "name",
  "email",
  "emailverified",
  "password",
  "username",
  "displayusername",
  "image",
  "createdat",
  "updatedat",
  "userid",
  "sessionid",
  "accountid",
  "token",
  "rememberme",
  "callbackurl",
  "fetchoptions",
  "query",
  "role",
  "roles",
  "permission",
  "permissions",
  "isadmin",
  "banned",
  "banreason",
  "banexpires"
])

const fieldName = /^[A-Za-z][A-Za-z0-9_]*$/u

/** Select the writable text inputs and explicit checkboxes supported at signup. */
export function projectSignUpFields(
  fields: readonly AdditionalField[]
): readonly AdditionalField[] {
  const counts = Array.reduce(
    fields,
    new Map<string, number>(),
    (byName, { name }) => {
      const key = name.toLowerCase()
      return byName.set(key, (byName.get(key) ?? 0) + 1)
    }
  )

  return Array.filter(fields, (field) => {
    const { name, signUp, type, inputType } = field
    const key = name.toLowerCase()
    return (
      (signUp === true || signUp === "above" || signUp === "below") &&
      !field.readOnly &&
      fieldName.test(name) &&
      !reservedNames.has(key) &&
      counts.get(key) === 1 &&
      field.render === undefined &&
      field.validate === undefined &&
      ((type === "string" &&
        (inputType === undefined || inputType === "input")) ||
        (type === "boolean" && inputType === "checkbox"))
    )
  })
}

export type SignUpFieldAdmission = (
  input: Redacted.Redacted<SignUpFieldValues> | undefined
) => Option.Option<SignUpFieldValues>

export function makeSignUpFieldAdmission(
  fields: readonly AdditionalField[]
): SignUpFieldAdmission {
  const writable = pipe(
    fields,
    projectSignUpFields,
    Array.map((field) => [field.name, field] as const),
    (entries) => new Map(entries)
  )

  return (input) => {
    if (input !== undefined && !Redacted.isRedacted(input)) {
      return Option.none()
    }

    const values: unknown = input === undefined ? {} : Redacted.value(input)
    if (values === null || typeof values !== "object") {
      return Option.none()
    }

    const prototype: unknown = Object.getPrototypeOf(values)
    if (prototype !== Object.prototype && prototype !== null) {
      return Option.none()
    }

    const accepted: [string, string | boolean | null][] = []
    for (const key of Reflect.ownKeys(values)) {
      if (typeof key !== "string") {
        return Option.none()
      }

      const maybeField = Option.fromUndefinedOr(writable.get(key))
      const entry = Object.getOwnPropertyDescriptor(values, key)
      if (
        Option.isNone(maybeField) ||
        !entry?.enumerable ||
        !("value" in entry)
      ) {
        return Option.none()
      }

      const field = maybeField.value
      const value: unknown = entry.value
      const isText = typeof value === "string" || value === null
      const isCheckbox = typeof value === "boolean"
      if (
        !(
          (field.type === "string" && isText) ||
          (field.type === "boolean" && isCheckbox)
        )
      ) {
        return Option.none()
      }

      const projected = value === "" ? null : value
      if (validateAdditionalFieldRequired(field, projected, "required")) {
        return Option.none()
      }

      accepted.push([key, projected])
    }

    for (const [key, field] of writable) {
      if (field.required && !Object.hasOwn(values, key)) {
        return Option.none()
      }
    }

    return Option.some(Object.fromEntries(accepted))
  }
}
