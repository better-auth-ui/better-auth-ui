import { AuthProvider } from "@/components/auth/auth-provider"
import { OrganizationSwitcher } from "@/components/auth/organization/organization-switcher"
import { OrganizationsEmpty } from "@/components/auth/organization/organizations-empty"
import { organizationPlugin } from "@/lib/auth/organization-plugin"
import type { OrganizationPluginOptions } from "@better-auth-ui/core/plugins/organization"
import { render, screen } from "@solidjs/testing-library"
import { QueryClient } from "@tanstack/solid-query"
import type { JSX } from "solid-js"
import { describe, expect, it, onTestFinished, vi } from "vitest"
import { userEvent } from "vitest/browser"
import "@/styles/globals.css"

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
} as never

function mountWith(
  options: OrganizationPluginOptions,
  children: () => JSX.Element
) {
  const plugin = organizationPlugin(options)
  const { unmount } = render(() => (
    <AuthProvider
      authClient={authClient}
      navigate={vi.fn<(...args: unknown[]) => void>()}
      plugins={[plugin]}
      queryClient={new QueryClient()}
    >
      {children}
    </AuthProvider>
  ))
  onTestFinished(unmount)
  return plugin.localization
}

describe("Solid/Zaidan organization creation controls", () => {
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
      const localization = mountWith(options, () => (
        <OrganizationSwitcher
          {...(hideCreate !== undefined && { hideCreate })}
        />
      ))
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
    async ({ options, shown }) => {
      const localization = mountWith(options, () => (
        <OrganizationsEmpty onCreatePress={() => {}} />
      ))

      expect(
        await screen.findByText(localization.noOrganizations)
      ).toBeInTheDocument()
      expect(
        screen.queryByRole("button", {
          name: localization.createOrganization
        }) !== null
      ).toBe(shown)
    }
  )
})
