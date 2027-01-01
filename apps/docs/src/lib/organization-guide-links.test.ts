import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, expect, it, vi } from "vitest"
import type * as React from "react"

import {
  OrganizationGuideLink as GuideLink,
  OrganizationRolesPageLink as RolesLink
} from "./organization-guide-links"

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) =>
    getSnapshot()
}))

vi.mock("fumadocs-ui/mdx", () => ({
  default: {
    a: (props: React.ComponentProps<"a">) =>
      createElement("a", { ...props, "data-navigation": "router" })
  }
}))

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    preload,
    ...props
  }: Omit<React.ComponentProps<"a">, "href"> & {
    to?: string
    preload: "intent" | false
  }) =>
    createElement("a", {
      ...props,
      href: to,
      "data-navigation": "router",
      "data-preload": String(preload)
    })
}))

const guide = "/docs/effectcn/plugins/organization"
const roles = `${guide}/organization-roles`
const edit = `${roles}#edit-role-permissions`
const teams = `${guide}/organization-teams`

function navigationOf(
  Link: typeof GuideLink | typeof RolesLink,
  href: string,
  secure: boolean
) {
  vi.stubGlobal("window", { isSecureContext: secure })
  const element = createElement(Link, { href }, "Organization")
  const view = renderToStaticMarkup(element)
  if (view === `<a href="${href}">Organization</a>`) return "document"
  if (
    view.includes(`href="${href}"`) &&
    view.includes('data-navigation="router"') &&
    view.endsWith(">Organization</a>")
  ) {
    return "router"
  }
  return view
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it("uses document navigation for the exact edit link on HTTP", () => {
  const create = `${roles}#create-a-role`
  const withQuery = `${roles}?source=guide#edit-role-permissions`
  expect(navigationOf(GuideLink, edit, false)).toBe("document")
  expect(navigationOf(GuideLink, edit, true)).toBe("router")
  expect(navigationOf(GuideLink, create, false)).toBe("router")
  expect(navigationOf(GuideLink, withQuery, false)).toBe("router")
})

it("keeps the existing Roles and Teams catalogue fallbacks", () => {
  for (const href of [roles, teams]) {
    expect(navigationOf(GuideLink, href, false)).toBe("document")
    expect(navigationOf(GuideLink, href, true)).toBe("router")
  }
})

it("uses a same-tab document link back to the guide on HTTP", () => {
  const rolesSection = `${guide}#dynamic-organization-roles`
  const memberships = `${guide}/organizations`
  expect(navigationOf(RolesLink, guide, false)).toBe("document")
  expect(navigationOf(RolesLink, guide, true)).toBe("router")
  expect(navigationOf(RolesLink, rolesSection, false)).toBe("router")
  expect(navigationOf(RolesLink, memberships, false)).toBe("router")
})

it("preserves the sidebar anchor props and router prefetch choice", () => {
  vi.stubGlobal("window", { isSecureContext: false })
  const props = {
    href: guide,
    className: "docs-nav-item",
    "aria-current": "page" as const,
    prefetch: false
  }
  const element = createElement(RolesLink, props, "Organization")
  expect(renderToStaticMarkup(element)).toBe(
    `<a href="${guide}" class="docs-nav-item" aria-current="page">Organization</a>`
  )

  vi.stubGlobal("window", { isSecureContext: true })
  const view = renderToStaticMarkup(element)
  expect(view).toContain('data-preload="false"')
  expect(view).toContain('class="docs-nav-item" aria-current="page"')
})
