export type OrganizationBillingCodePolicy = "writable" | "read-only"

export type OrganizationBillingCodeInput = {
  readonly billingCode?: string | null
}

const maxBillingCodeLength = 128

export function resolveOrganizationBillingCodePolicy(
  input: unknown
): OrganizationBillingCodePolicy | undefined {
  if (input === undefined || input === "writable" || input === "read-only")
    return input
  throw new Error("Organization billing code requires a valid policy.")
}

export function organizationBillingCodeSchema(
  policy: OrganizationBillingCodePolicy
) {
  return {
    organization: {
      additionalFields: {
        billingCode: {
          type: "string" as const,
          required: false,
          input: policy === "writable"
        }
      }
    }
  }
}

export function parseOrganizationBillingCode(
  input: object,
  policy: OrganizationBillingCodePolicy | undefined
): string | null | undefined | false {
  if (!("billingCode" in input)) return undefined
  if (policy !== "writable") return false

  const { billingCode } = input
  if (billingCode === null) return null
  return typeof billingCode === "string" &&
    billingCode.length <= maxBillingCodeLength
    ? billingCode
    : false
}
