import { Effect, Layer, Option } from "effect"
import { Query, Renderer } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { afterEach, expect, it, vi } from "vitest"
import {
  DynamicRoleResult,
  mountOrganizationPage,
  organizationCommandsLive,
  organizationPlugin,
  OrganizationRoles,
  ReadDynamicRoleCatalogue,
  readOrganizationOptions
} from "./components/auth/organization"
import { OrganizationDangerZone } from "./components/auth/organization/organization-danger-zone"
import { OrganizationPeople } from "./components/auth/organization/organization-people"
import { OrganizationProfile } from "./components/auth/organization/organization-profile"

vi.mock(import("effect/ui/html"), async (importOriginal) => {
  const html = await importOriginal()
  return { ...html, BrowserHost: { ...html.BrowserHost } }
})

const dynamicAccessControl = {
  enabled: true,
  permissions: { invoice: { label: "Invoices", actions: { read: "View" } } }
}
const options = (enabled?: boolean) =>
  readOrganizationOptions({
    plugins: [
      organizationPlugin({
        ...(enabled === undefined
          ? {}
          : { dynamicAccessControl: { ...dynamicAccessControl, enabled } }),
        viewPaths: { organization: { roles: "permissions" } }
      })
    ]
  })
const elements = { outlet: {} as HTMLElement, dangerZone: {} as HTMLElement }
const opened = {
  slug: "north",
  organizationId: "north-id",
  organizationName: "North"
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("preserves configured role labels and the Roles segment in installed settings", () => {
  expect(options(true)).toMatchObject({
    dynamicAccessControl,
    viewPaths: { organization: { roles: "permissions" } }
  })
  expect(options()).not.toHaveProperty("dynamicAccessControl")
})

it("mounts Roles with the opened organization identity and configured labels", () => {
  const mount = vi.spyOn(BrowserHost, "mount").mockReturnValue(Layer.empty)
  mountOrganizationPage(elements, {
    page: { ...opened, page: "roles" },
    organizationOptions: options(true)
  })
  expect(mount.mock.calls).toStrictEqual([
    [
      OrganizationRoles,
      {
        organizationId: opened.organizationId,
        permissions: dynamicAccessControl.permissions
      },
      elements.outlet
    ]
  ])
})

it.each([
  [undefined, opened],
  [false, opened],
  [true, { ...opened, organizationId: "../other" }],
  [true, { ...opened, slug: "../other" }]
] as const)(
  "does not mount an ineligible Roles page (%s, %o)",
  (enabled, target) => {
    const mount = vi.spyOn(BrowserHost, "mount").mockReturnValue(Layer.empty)
    mountOrganizationPage(elements, {
      page: { ...target, page: "roles" },
      organizationOptions: options(enabled)
    })
    expect(mount).not.toHaveBeenCalled()
  }
)

it("retains Settings and People mounts without dynamic role configuration", () => {
  const mount = vi.spyOn(BrowserHost, "mount").mockReturnValue(Layer.empty)
  for (const page of ["settings", "people"] as const) {
    mountOrganizationPage(elements, {
      page: { ...opened, page },
      organizationOptions: options()
    })
  }
  expect(mount.mock.calls.map(([view]) => view)).toStrictEqual([
    OrganizationProfile,
    OrganizationDangerZone,
    OrganizationPeople
  ])
})

it("honors a server denial through the grouped Roles command", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(() =>
    Promise.resolve(new Response(null, { status: 403 }))
  )
  vi.stubGlobal("fetch", fetch)
  const result = await Effect.runPromise(
    Effect.gen(function* () {
      const read = yield* ReadDynamicRoleCatalogue
      return yield* read({ organizationId: opened.organizationId })
    }).pipe(
      Effect.scoped,
      Effect.provide([
        organizationCommandsLive,
        Query.layer(),
        Layer.succeed(Renderer.Refs, {
          lookup: () => Effect.succeed(Option.none())
        }),
        Layer.succeed(Html.Host, BrowserHost.htmlHost)
      ])
    )
  )
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(result).toStrictEqual(DynamicRoleResult.Denied())
})
