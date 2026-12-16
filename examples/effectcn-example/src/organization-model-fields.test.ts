import {
  organizationPlugin as sdkPlugin,
  readOrganizationOptions as readSdkOptions,
  type OrganizationPluginOptions as SdkOptions
} from "@better-auth-ui/effect-ui"
import { expect, expectTypeOf, it, vi } from "vitest"
import {
  organizationPlugin,
  readOrganizationOptions,
  type OrganizationPluginOptions
} from "./components/auth/organization/organization-plugin"
import { organizationPlugin as routePlugin } from "./organization-route-config"

const billingCode = {
  name: "billingCode",
  type: "string",
  label: "Billing code"
} as const

it("uses the same narrow option contract as the SDK", () => {
  expectTypeOf<OrganizationPluginOptions["modelFields"]>().toEqualTypeOf<
    SdkOptions["modelFields"]
  >()
  expectTypeOf<OrganizationPluginOptions["additionalFields"]>().toEqualTypeOf<
    SdkOptions["additionalFields"]
  >()
})

it("resolves installed plugin metadata with Core precedence and SDK parity", () => {
  const legacy = [{ ...billingCode, defaultValue: "legacy", readOnly: true }]
  const chosen = [{ ...billingCode, defaultValue: null, readOnly: false }]

  const cases = [
    { options: {}, modelFields: undefined },
    { options: { modelFields: {} }, modelFields: undefined },
    {
      options: { additionalFields: legacy },
      modelFields: { organization: legacy }
    },
    {
      options: { modelFields: {}, additionalFields: legacy },
      modelFields: { organization: legacy }
    },
    {
      options: {
        modelFields: { organization: chosen },
        additionalFields: legacy
      },
      modelFields: { organization: chosen }
    },
    {
      options: { modelFields: { organization: [] }, additionalFields: legacy },
      modelFields: { organization: [] }
    }
  ]

  for (const { options, modelFields } of cases) {
    const configured = {
      ...options,
      hideSlug: true,
      viewPaths: { auth: { acceptInvitation: "join-team" } }
    }
    const installed = organizationPlugin(configured)
    const expected = {
      slug: null,
      slugPrefix: "@",
      hideSlug: true,
      viewPaths: configured.viewPaths,
      ...(modelFields === undefined ? {} : { modelFields })
    }
    expect(installed).toStrictEqual({
      ...expected,
      id: "organization",
      authViewPaths: { acceptInvitation: "join-team" }
    })
    expect(readOrganizationOptions({ plugins: [installed] })).toStrictEqual(
      expected
    )
    expect(
      readOrganizationOptions({ plugins: [routePlugin(configured)] })
    ).toStrictEqual(expected)
    expect(readSdkOptions({ plugins: [sdkPlugin(configured)] })).toStrictEqual(
      expected
    )
  }
})

it("only carries JSON-safe billing-code descriptors from untyped metadata", () => {
  const render = vi.fn<() => void>()
  const rawPlugin = {
    id: "organization",
    additionalFields: [billingCode],
    modelFields: {
      organization: [
        { ...billingCode, render },
        { ...billingCode, name: "customField" },
        { ...billingCode, type: "boolean" },
        { ...billingCode, defaultValue: 2 },
        { ...billingCode, readOnly: render }
      ],
      team: [billingCode]
    }
  }
  const result = readOrganizationOptions({ plugins: [rawPlugin] })
  expect(result.modelFields).toStrictEqual({ organization: [billingCode] })
  expect(JSON.stringify(result.modelFields)).toBe(
    JSON.stringify({ organization: [billingCode] })
  )
  expect(readSdkOptions({ plugins: [rawPlugin] })).toStrictEqual(result)
  expect(render).not.toHaveBeenCalled()
})
