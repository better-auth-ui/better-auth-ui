import { expect, it } from "vitest"
import { startExample } from "../server/example"
import { markOrganizationsEnabled } from "../server/organization-settings"
import {
  organizationPlugin,
  resolveOrganizationRoutes
} from "./organization-route-config"

const permissions = {
  project: { label: "Projects", actions: { read: "View project" } }
}
it("cannot enable the fixture provider by configuring UI labels", async () => {
  const site = await startExample({
    port: 0,
    database: "fixture",
    enableOrganizationSettings: true,
    organizationOptions: { dynamicAccessControl: { permissions } }
  })
  try {
    expect(site.organizationDynamicRoleFixture).toBeUndefined()
    const response = await fetch(
      `${site.origin}/api/auth/organization-settings/dynamic-roles/north`
    )
    expect(response.status).toBe(404)
    expect(await response.json()).toStrictEqual({ code: "NOT_FOUND" })
  } finally {
    await site.close()
  }
})

const defaultHref = "/organization/@north/roles"
const role = { slug: "north", page: "roles" }

it("routes roles only for opted-in settings and preserves legacy and teams-only routing", () => {
  expect(resolveOrganizationRoutes().read(defaultHref)).toBeUndefined()
  const teams = resolveOrganizationRoutes({ teamsEnabled: true })
  expect(teams.read(defaultHref)).toBeUndefined()
  expect(teams.read(teams.href("north", "teams"))).toStrictEqual({
    slug: "north",
    page: "teams"
  })
  expect(
    resolveOrganizationRoutes({ rolesEnabled: true }).read(defaultHref)
  ).toStrictEqual(role)
  const disabled = resolveOrganizationRoutes({
    rolesEnabled: true,
    dynamicAccessControl: { enabled: false, permissions }
  })
  expect(disabled.read(defaultHref)).toBeUndefined()
  const routes = resolveOrganizationRoutes({
    dynamicAccessControl: { permissions }
  })
  expect(routes.href("north", "roles")).toBe(defaultHref)
  expect(routes.read(defaultHref)).toStrictEqual(role)
})

it("uses the configured roles href without shadowing another tab or its default alias", () => {
  const options = {
    teamsEnabled: true,
    dynamicAccessControl: { permissions }
  } as const
  const tabs = { settings: "profile", people: "members" }
  const routes = resolveOrganizationRoutes({
    ...options,
    viewPaths: { organization: { ...tabs, roles: "access" } }
  })
  expect(routes.href("north", "roles")).toBe("/organization/@north/access")
  expect(routes.read("/organization/@north/access")).toStrictEqual(role)
  expect(routes.read(defaultHref)).toStrictEqual(role)
  for (const roles of [
    "settings",
    "people",
    "profile",
    "members",
    "teams",
    "",
    "a/b",
    "a".repeat(65)
  ]) {
    expect(() =>
      resolveOrganizationRoutes({
        ...options,
        viewPaths: { organization: { ...tabs, roles } }
      })
    ).toThrow("Invalid organization view paths")
  }
})

it("serializes normalized presentation labels without carrying additional claims", () => {
  const dynamicAccessControl = { permissions, unrelated: "not presentation" }
  const plugin = organizationPlugin({ dynamicAccessControl })
  const html = markOrganizationsEnabled('<main id="app"></main>', plugin)
  const encoded = /data-organization-options="([^"]+)"/u.exec(html)?.[1]
  expect(JSON.parse(decodeURIComponent(encoded ?? "{}"))).toMatchObject({
    dynamicAccessControl: { enabled: true, permissions }
  })
  expect(decodeURIComponent(html)).not.toContain("not presentation")
})
