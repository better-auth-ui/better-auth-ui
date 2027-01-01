import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { render, screen } from "@testing-library/react"
import { afterEach, expect, it, onTestFinished, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { Organization } from "../src/components/auth/organization/organization"
import { Settings } from "../src/components/auth/settings/settings"
import { organizationPlugin } from "../src/lib/auth/organization-plugin"
import "../src/styles/app.css"
import type * as ReactModule from "@better-auth-ui/react"
import type * as OrganizationModule from "@better-auth-ui/react/plugins/organization"

const navigate = vi.fn<(options: { to: string }) => void>()
const plugin = organizationPlugin({
  teams: true,
  dynamicAccessControl: { enabled: true, permissions: {} }
})
const config = resolveAuthConfig({
  authClient: {} as AuthClient,
  navigate,
  plugins: [plugin]
})

vi.mock("@better-auth-ui/react", async (original) => ({
  ...(await original<typeof ReactModule>()),
  useAuth: () => config,
  useAuthenticate: () => undefined,
  useAuthPlugin: () => plugin
}))
vi.mock("@better-auth-ui/react/plugins/organization", async (original) => ({
  ...(await original<typeof OrganizationModule>()),
  useActiveOrganization: () => ({ data: { id: "org" }, isPending: false }),
  useHasPermission: () => ({ data: { success: true } })
}))
vi.mock("../src/components/auth/organization/organization-settings", () => ({
  OrganizationSettings: () => <p>Organization details</p>
}))
vi.mock("../src/components/auth/settings/account/account-settings", () => ({
  AccountSettings: () => <p>Account details</p>
}))

afterEach(() => {
  navigate.mockClear()
})

it.each([
  {
    label: "Organizations",
    route: "/settings/organizations",
    panel: <Settings view="account" />
  },
  {
    label: "People",
    route: "/organization/people",
    panel: <Organization view="settings" />
  }
])(
  "keeps the $label tab visible in a narrow panel",
  async ({ label, route, panel }) => {
    const { unmount } = render(<main className="w-72">{panel}</main>)
    onTestFinished(unmount)
    await document.fonts.ready
    const wrapper = screen.getByRole("main")
    expect(wrapper.clientWidth).toBe(288)
    const bounds = wrapper.getBoundingClientRect()
    const list = screen.getByRole("tablist").getBoundingClientRect()
    for (const tab of screen.getAllByRole("tab")) {
      const rect = tab.getBoundingClientRect()
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left)
      expect(rect.right).toBeLessThanOrEqual(bounds.right)
      expect(rect.bottom).toBeLessThanOrEqual(list.bottom)
      expect(tab.scrollWidth).toBeLessThanOrEqual(tab.clientWidth)
    }
    await userEvent.click(screen.getByRole("tab", { name: label }))
    expect(navigate).toHaveBeenCalledWith({ to: route })
  }
)
