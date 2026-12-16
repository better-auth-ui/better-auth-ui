import type { OrganizationPluginOptions } from "@better-auth-ui/core/plugins/organization"
import { QueryClient } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, onTestFinished } from "vitest"
import { userEvent } from "vitest/browser"
import { AuthProvider } from "../src/components/auth/auth-provider"
import { OrganizationSwitcher } from "../src/components/auth/organization/organization-switcher"
import { OrganizationsEmpty } from "../src/components/auth/organization/organizations-empty"
import { organizationPlugin } from "../src/lib/auth/organization-plugin"

const organization = {
  id: "org",
  name: "Acme",
  slug: "acme",
  createdAt: new Date()
}
const authClient = {
  getSession: () => Promise.resolve({ user: { id: "user", name: "Ada" } }),
  organization: {
    getFullOrganization: () => Promise.resolve(organization),
    list: () => Promise.resolve([organization])
  }
} as unknown as Parameters<typeof AuthProvider>[0]["authClient"]

function mountWith(options: OrganizationPluginOptions, children: ReactNode) {
  const plugin = organizationPlugin(options)
  const { unmount } = render(
    <AuthProvider
      authClient={authClient}
      navigate={() => {}}
      queryClient={new QueryClient()}
      Link={({ href, children: label, ...props }) => (
        <a href={href} {...props}>
          {label}
        </a>
      )}
      plugins={[plugin]}
    >
      {children}
    </AuthProvider>
  )
  onTestFinished(unmount)
  return plugin.localization
}

describe("React Aria organization creation controls", () => {
  it.each([
    { options: {}, hideCreate: undefined, shown: true },
    {
      options: { allowOrganizationCreation: false },
      hideCreate: undefined,
      shown: false
    },
    { options: {}, hideCreate: true, shown: false },
    {
      options: { allowOrganizationCreation: false },
      hideCreate: false,
      shown: true
    }
  ])(
    "shows the switcher's create item only when allowed: %j",
    async ({ options, hideCreate, shown }) => {
      const localization = mountWith(
        options,
        <OrganizationSwitcher
          {...(hideCreate !== undefined && { hideCreate })}
        />
      )
      await userEvent.click(
        await screen.findByRole("button", { name: /Acme/u })
      )
      await screen.findByRole("menu")

      expect(
        screen.queryByRole("menuitem", {
          name: localization.createOrganization
        }) !== null
      ).toBe(shown)
    }
  )

  it.each([
    { options: {}, shown: true },
    { options: { allowOrganizationCreation: false }, shown: false }
  ])(
    "shows the empty state's create button only when allowed: %j",
    ({ options, shown }) => {
      const localization = mountWith(
        options,
        <OrganizationsEmpty onCreatePress={() => {}} />
      )

      expect(screen.getByText(localization.noOrganizations)).toBeInTheDocument()
      expect(
        screen.queryByRole("button", {
          name: localization.createOrganization
        }) !== null
      ).toBe(shown)
    }
  )
})
