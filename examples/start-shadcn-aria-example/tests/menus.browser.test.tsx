import { resolveAuthConfig, type AuthClient } from "@better-auth-ui/core"
import { organizationPlugin as createOrganizationPlugin } from "@better-auth-ui/core/plugins/organization"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { UserButton } from "../src/components/auth/user/user-button"
import { OrganizationSwitcher } from "../src/components/auth/organization/organization-switcher"
import { TeamSwitcher } from "../src/components/auth/organization/team-switcher"
import { OrganizationTableViewOptions } from "../src/components/auth/organization/organization-table-view-options"
import { useState } from "react"
import "../src/styles/app.css"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"
import type * as BetterAuthUiReactPluginsOrganizationModule from "@better-auth-ui/react/plugins/organization"

const navigate = vi.fn<(...args: unknown[]) => void>()
const config = resolveAuthConfig({ authClient: {} as AuthClient, navigate })
const organizationPlugin = createOrganizationPlugin()
const activeOrganization = {
  id: "org-one",
  name: "First organization",
  slug: "first"
}
const otherOrganization = {
  id: "org-two",
  name: "Second organization",
  slug: "second"
}
const session = { user: { id: "user", name: "Ada", email: "ada@example.com" } }
const setActiveOrganization = vi.fn<(...args: unknown[]) => unknown>()
const setActiveTeam = vi.fn<(...args: unknown[]) => unknown>()

vi.mock("@better-auth-ui/react", async (original) => ({
  ...(await original<typeof BetterAuthUiReactModule>()),
  useAuth: () => config,
  useSession: () => ({ data: session, isPending: false }),
  useAuthPlugin: () => organizationPlugin
}))
vi.mock("@better-auth-ui/react/plugins/multi-session", () => ({
  useSetActiveSession: () => ({ isPending: false })
}))
vi.mock("@better-auth-ui/react/plugins/organization", async (original) => ({
  ...(await original<typeof BetterAuthUiReactPluginsOrganizationModule>()),
  useActiveOrganization: () => ({ data: activeOrganization, isPending: false }),
  useListOrganizations: () => ({
    data: [activeOrganization, otherOrganization],
    isPending: false
  }),
  useSetActiveOrganization: () => ({ mutate: setActiveOrganization }),
  useListUserTeams: () => ({
    data: [{ id: "team", name: "Engineering" }],
    isPending: false
  }),
  useSetActiveTeam: () => ({ mutate: setActiveTeam, isPending: false }),
  useListOrganizationMembers: () => ({
    data: { members: [] },
    isPending: false
  }),
  useActiveMemberRole: () => ({ data: { role: "owner" }, isPending: false }),
  useHasPermission: () => ({ data: { success: true }, isPending: false }),
  useCreateOrganization: () => ({
    mutateAsync: vi.fn<(...args: unknown[]) => unknown>(),
    isPending: false
  })
}))

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe("React Aria menus", () => {
  it("opens settings from the user menu with the keyboard", async () => {
    render(<UserButton size="icon" />)
    const trigger = screen.getByRole("button", {
      name: config.localization.auth.account
    })
    trigger.focus()
    await userEvent.keyboard("{ArrowDown}")
    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("menuitem", {
          name: config.localization.settings.settings
        })
      )
    })
    await userEvent.keyboard("{Enter}")
    expect(navigate).toHaveBeenCalledWith({
      to: `${config.basePaths.settings}/${config.viewPaths.settings.account}`
    })
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
  })

  it("restores focus to the user menu trigger on Escape", async () => {
    render(<UserButton size="icon" />)
    const trigger = screen.getByRole("button", {
      name: config.localization.auth.account
    })
    trigger.focus()
    await userEvent.keyboard("{ArrowDown}")
    await screen.findByRole("menu")
    await userEvent.keyboard("{Escape}")
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
      expect(document.activeElement).toBe(trigger)
    })
    expect(navigate).not.toHaveBeenCalled()
  })

  it("switches organizations from the native menu collection", async () => {
    render(<OrganizationSwitcher hideCreate />)
    await userEvent.click(
      screen.getByRole("button", { name: /First organization/u })
    )
    await userEvent.click(
      await screen.findByRole("menuitem", { name: /Second organization/u })
    )
    expect(setActiveOrganization).toHaveBeenCalledWith({
      organizationId: otherOrganization.id
    })
  })

  it("accepts a custom team trigger and changes teams", async () => {
    const onTeamChange = vi.fn<(...args: unknown[]) => unknown>()
    render(
      <TeamSwitcher
        organizationId="org-one"
        onTeamChange={(value) => {
          onTeamChange(value)
        }}
        syncSession
        trigger={<button type="button">Choose team</button>}
      />
    )
    await userEvent.click(screen.getByRole("button", { name: "Choose team" }))
    await userEvent.click(
      await screen.findByRole("menuitem", { name: "Engineering" })
    )
    expect(onTeamChange).toHaveBeenCalledWith({
      id: "team",
      name: "Engineering"
    })
    expect(setActiveTeam).toHaveBeenCalledWith({
      organizationId: "org-one",
      teamId: "team"
    })
  })

  it("toggles visible columns without closing the menu", async () => {
    function Columns() {
      const [visible, setVisible] = useState(true)
      return (
        <OrganizationTableViewOptions
          localization={organizationPlugin.localization}
          columns={[
            { id: "role", label: "Role", visible, onVisibleChange: setVisible }
          ]}
        />
      )
    }
    render(<Columns />)
    await userEvent.click(
      screen.getByRole("button", {
        name: organizationPlugin.localization.columns
      })
    )
    const role = await screen.findByRole("menuitemcheckbox", { name: "Role" })
    expect(role.getAttribute("aria-checked")).toBe("true")
    await userEvent.click(role)
    await waitFor(() => {
      expect(role.getAttribute("aria-checked")).toBe("false")
    })
    expect(screen.getByRole("menu")).toBeTruthy()
  })
})
