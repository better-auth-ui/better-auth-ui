import { expect, it } from "vitest"
import { readInvitationAuthRoute } from "./invitation-auth-route"
import {
  baseAuthViewPaths,
  organizationPlugin,
  resolveOrganizationRoutes
} from "./organization-route-config"

it("resolves the default and the one configured Organization auth view", () => {
  const defaults = resolveOrganizationRoutes(organizationPlugin())
  const plugin = organizationPlugin({
    viewPaths: {
      auth: { acceptInvitation: "join-team" },
      settings: { organizations: "workspaces" }
    }
  })
  const configured = resolveOrganizationRoutes(plugin)
  expect(plugin.authViewPaths.acceptInvitation).toBe("join-team")
  expect(baseAuthViewPaths.signIn).toBe("sign-in")
  expect(defaults.acceptInvitationHref).toBe("/auth/accept-invitation")
  expect(configured.acceptInvitationHref).toBe("/auth/join-team")
  expect(configured.organizationsHref).toBe("/settings/workspaces")
  expect(configured.read("/settings/organizations")).toStrictEqual({
    page: "organizations"
  })
  expect(configured.read("/organization/@north/people")).toStrictEqual({
    page: "people",
    slug: "north"
  })
  for (const acceptInvitation of [
    ...Object.values(baseAuthViewPaths),
    "",
    "../sign-in",
    "team/join",
    "A",
    "valid-looking\n",
    "a".repeat(65)
  ]) {
    expect(() =>
      organizationPlugin({ viewPaths: { auth: { acceptInvitation } } })
    ).toThrow("Invalid organization view paths")
  }
})

it("admits only the exact path and a single bounded identifier", () => {
  const href = "/auth/join-team"
  const origin = "http://127.0.0.1"
  const read = (target: string) =>
    readInvitationAuthRoute(new URL(target, origin), href)
  for (const id of ["a", "A_b-0", "a".repeat(128)]) {
    expect(read(`${href}?invitationId=${id}`)).toBe(id)
  }
  for (const target of [
    "/auth/accept-invitation?invitationId=a",
    href,
    `${href}?`,
    `${href}/?invitationId=a`,
    `${href}?invitationId=`,
    `${href}?invitationId=a&invitationId=b`,
    `${href}?invitationId=a&extra=b`,
    `${href}?invitationId=a&`,
    `${href}?invitationId=a#`,
    `${href}?invitationId=a#details`,
    `${href}?invitationId=%61`,
    `${href}?invitationId=a+b`,
    `${href}?invitationId=${"a".repeat(129)}`
  ]) {
    expect(read(target)).toBeUndefined()
  }
})
