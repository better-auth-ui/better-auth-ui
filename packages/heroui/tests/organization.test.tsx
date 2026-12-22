import { QueryClient } from "@tanstack/react-query"
import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { AuthProvider } from "../src/components/auth/auth-provider"
import { CreateOrganizationDialog } from "../src/components/auth/organization/create-organization-dialog"
import { InviteMemberDialog } from "../src/components/auth/organization/invite-member-dialog"
import { OrganizationProfile } from "../src/components/auth/organization/organization-profile"
import { OrganizationSwitcher } from "../src/components/auth/organization/organization-switcher"
import { OrganizationsEmpty } from "../src/components/auth/organization/organizations-empty"
import { SlugField } from "../src/components/auth/organization/slug-field"
import { organizationPlugin } from "../src/lib/auth/organization-plugin"

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  })
}

const DEBOUNCE_TIMEOUT = 2500

async function sleep(ms: number) {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, ms)
    })
  })
}

function createSlugFieldAuthClient(
  impl: (params: { slug: string }) => Promise<{ status: boolean }> = () =>
    Promise.resolve({ status: true })
) {
  const checkSlug =
    vi.fn<(params: { slug: string }) => Promise<{ status: boolean }>>(impl)
  return {
    organization: { checkSlug },
    useSession: () => ({ data: null, isPending: false, error: null })
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"] & {
    organization: { checkSlug: typeof checkSlug }
  }
}

function createOrganizationAuthClient(
  create: () => Promise<unknown> = () =>
    Promise.resolve({ data: {}, error: null })
) {
  const createOrganization = vi.fn<() => Promise<unknown>>(create)
  const checkSlug = vi.fn<() => Promise<{ status: boolean }>>(() =>
    Promise.resolve({
      status: true
    })
  )
  return {
    organization: { create: createOrganization, checkSlug },
    useSession: () => ({
      data: { user: { id: "user-id" } },
      isPending: false,
      error: null
    })
  } as unknown as Parameters<typeof AuthProvider>[0]["authClient"] & {
    organization: {
      create: typeof createOrganization
      checkSlug: typeof checkSlug
    }
  }
}

function createOrganizationScopeAuthClient() {
  const organization = {
    id: "org",
    name: "Acme",
    slug: "acme",
    createdAt: new Date()
  }
  const authClient = {
    getSession: vi.fn<() => Promise<{ user: { id: string; name: string } }>>(
      () => Promise.resolve({ user: { id: "user", name: "Alex" } })
    ),
    organization: {
      getFullOrganization: vi.fn<
        () => Promise<{
          id: string
          name: string
          slug: string
          createdAt: Date
        }>
      >(() => Promise.resolve(organization)),
      list: vi.fn<
        () => Promise<
          { id: string; name: string; slug: string; createdAt: Date }[]
        >
      >(() => Promise.resolve([organization])),
      listMembers: vi.fn<() => Promise<{ members: never[]; total: number }>>(
        () => Promise.resolve({ members: [], total: 0 })
      ),
      hasPermission: vi.fn<() => Promise<{ success: boolean }>>(() =>
        Promise.resolve({
          success: true
        })
      ),
      listInvitations: vi.fn<() => Promise<never[]>>(() => Promise.resolve([])),
      listTeams: vi.fn<() => Promise<never[]>>(() => Promise.resolve([]))
    }
  }
  return authClient as typeof authClient &
    Parameters<typeof AuthProvider>[0]["authClient"]
}

function renderCreateOrganizationDialog({
  authClient = createOrganizationAuthClient(),
  isOpen = true,
  onOpenChange = vi.fn<(open: boolean) => void>(),
  hideSlug,
  localHideSlug,
  validate = async () => {}
}: {
  authClient?: ReturnType<typeof createOrganizationAuthClient>
  isOpen?: boolean
  onOpenChange?: (open: boolean) => void
  hideSlug?: boolean
  localHideSlug?: boolean
  validate?: () => Promise<void>
} = {}) {
  const queryClient = createTestQueryClient()
  const renderDialog = (open: boolean) => (
    <AuthProvider
      authClient={authClient}
      navigate={() => {}}
      plugins={[
        organizationPlugin({
          ...(hideSlug !== undefined && { hideSlug }),
          checkSlug: false,
          additionalFields: [
            {
              name: "approval",
              type: "string",
              label: "Approval",
              inputType: "hidden",
              defaultValue: "approved",
              validate
            }
          ]
        })
      ]}
      queryClient={queryClient}
    >
      <CreateOrganizationDialog
        isOpen={open}
        onOpenChange={onOpenChange}
        hideSlug={localHideSlug}
      />
    </AuthProvider>
  )
  const view = render(renderDialog(isOpen))

  return {
    ...view,
    authClient,
    rerenderDialog: (open: boolean) => {
      view.rerender(renderDialog(open))
    }
  }
}

function ControlledSlugField({
  initialValue = "",
  currentSlug
}: {
  initialValue?: string | undefined
  currentSlug?: string | undefined
}) {
  const [value, setValue] = useState(initialValue)
  return (
    <SlugField value={value} onChange={setValue} currentSlug={currentSlug} />
  )
}

function renderSlugField(
  options: {
    authClient?: ReturnType<typeof createSlugFieldAuthClient>
    pluginOptions?: Parameters<typeof organizationPlugin>[0]
    initialValue?: string
    currentSlug?: string
  } = {}
) {
  const authClient = options.authClient ?? createSlugFieldAuthClient()
  const { container } = render(
    <AuthProvider
      authClient={authClient}
      navigate={() => {}}
      plugins={[organizationPlugin(options.pluginOptions)]}
      queryClient={createTestQueryClient()}
    >
      <ControlledSlugField
        initialValue={options.initialValue}
        currentSlug={options.currentSlug}
      />
    </AuthProvider>
  )
  return { authClient, container }
}

describe("<SlugField />", () => {
  it("renders no availability indicator before any input", () => {
    const { container } = renderSlugField()

    expect(container.querySelector(".text-success")).not.toBeInTheDocument()
    expect(container.querySelector(".text-danger")).not.toBeInTheDocument()
  })

  it("shows the check icon after typing a free slug", async () => {
    const user = userEvent.setup()
    const { authClient, container } = renderSlugField({
      authClient: createSlugFieldAuthClient(() =>
        Promise.resolve({ status: true })
      )
    })

    await user.type(screen.getByLabelText("Slug"), "my-org")

    await waitFor(
      () => {
        expect(authClient.organization.checkSlug).toHaveBeenCalledTimes(1)
      },
      { timeout: DEBOUNCE_TIMEOUT }
    )

    expect(authClient.organization.checkSlug).toHaveBeenCalledWith(
      expect.objectContaining({
        slug: "my-org",
        fetchOptions: expect.objectContaining({ throw: true })
      })
    )

    await waitFor(() => {
      expect(container.querySelector(".text-success")).toBeInTheDocument()
    })
  })

  it("shows the X icon when the slug is unavailable", async () => {
    const user = userEvent.setup()
    const { container } = renderSlugField({
      authClient: createSlugFieldAuthClient(() =>
        Promise.reject(new Error("ORGANIZATION_SLUG_ALREADY_TAKEN"))
      )
    })

    await user.type(screen.getByLabelText("Slug"), "taken")

    await waitFor(
      () => {
        expect(container.querySelector(".text-danger")).toBeInTheDocument()
      },
      { timeout: DEBOUNCE_TIMEOUT }
    )
  })

  it("does not call checkSlug when checkSlug is disabled", async () => {
    const user = userEvent.setup()
    const { authClient, container } = renderSlugField({
      pluginOptions: { checkSlug: false }
    })

    await user.type(screen.getByLabelText("Slug"), "my-org")
    await sleep(700)

    expect(authClient.organization.checkSlug).not.toHaveBeenCalled()
    expect(container.querySelector(".text-success")).not.toBeInTheDocument()
  })

  it("skips the availability check when the value matches currentSlug", async () => {
    const { authClient } = renderSlugField({
      currentSlug: "my-org",
      initialValue: "my-org"
    })

    await sleep(700)

    expect(authClient.organization.checkSlug).not.toHaveBeenCalled()
  })
})

describe("<CreateOrganizationDialog />", () => {
  it.each([{ hideSlug: true }, { localHideSlug: true }])(
    "creates an organization with a generated slug when hidden: %j",
    async (options) => {
      const user = userEvent.setup()
      const { authClient } = renderCreateOrganizationDialog(options)
      expect(screen.queryByLabelText("Slug")).not.toBeInTheDocument()
      await user.type(screen.getByLabelText("Name"), "  Café Partners  ")
      await user.click(
        screen.getByRole("button", { name: "Create organization" })
      )
      await waitFor(() => {
        expect(authClient.organization.create).toHaveBeenCalledWith(
          expect.objectContaining({
            name: "  Café Partners  ",
            slug: "cafe-partners"
          })
        )
      })
    }
  )

  it("allows a visible field override and preserves a manually edited slug", async () => {
    const user = userEvent.setup()
    const { authClient } = renderCreateOrganizationDialog({
      hideSlug: true,
      localHideSlug: false
    })
    await user.type(screen.getByLabelText("Name"), "Acme")
    const slug = screen.getByLabelText("Slug")
    await user.clear(slug)
    await user.type(slug, "custom")
    await user.type(screen.getByLabelText("Name"), " Partners")
    await user.click(
      screen.getByRole("button", { name: "Create organization" })
    )
    await waitFor(() => {
      expect(authClient.organization.create).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Acme Partners", slug: "custom" })
      )
    })
  })

  it("retries a hidden slug collision and closes after successful creation", async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn<(...args: unknown[]) => void>()
    const authClient = createOrganizationAuthClient()
    authClient.organization.create.mockRejectedValueOnce(
      Object.assign(new Error("Organization already exists"), {
        error: { code: "ORGANIZATION_ALREADY_EXISTS" }
      })
    )
    renderCreateOrganizationDialog({ authClient, hideSlug: true, onOpenChange })
    await user.type(screen.getByLabelText("Name"), "Acme")
    await user.click(
      screen.getByRole("button", { name: "Create organization" })
    )

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
    expect(authClient.organization.create).toHaveBeenCalledTimes(2)
    expect(authClient.organization.checkSlug).toHaveBeenCalledTimes(2)
    expect(authClient.organization.create).toHaveBeenLastCalledWith(
      expect.objectContaining({
        slug: expect.stringMatching(/^acme-[a-z0-9]+-[a-z0-9]+$/u)
      })
    )
  })

  it("keeps hidden creation open when the server rejects creation", async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn<(...args: unknown[]) => void>()
    const authClient = createOrganizationAuthClient(() =>
      Promise.reject(new Error("Organization limit reached"))
    )
    renderCreateOrganizationDialog({ authClient, hideSlug: true, onOpenChange })
    await user.type(screen.getByLabelText("Name"), "Acme")
    const submit = screen.getByRole("button", { name: "Create organization" })
    await user.click(submit)
    await waitFor(() => {
      expect(authClient.organization.create).toHaveBeenCalledOnce()
    })
    await waitFor(() =>
      expect(submit).not.toHaveAttribute("data-pending", "true")
    )
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it("does not create an organization when validation finishes after closing", async () => {
    const user = userEvent.setup()
    const validation = Promise.withResolvers<undefined>()
    const validate = vi.fn<() => Promise<void>>(() => validation.promise)
    const { authClient, rerenderDialog } = renderCreateOrganizationDialog({
      validate
    })

    await user.type(screen.getByLabelText("Name"), "Acme")
    await user.click(
      screen.getByRole("button", { name: "Create organization" })
    )
    await waitFor(() => {
      expect(validate).toHaveBeenCalledTimes(1)
    })

    rerenderDialog(false)
    rerenderDialog(true)
    await act(() => {
      validation.resolve(undefined)
      return Promise.resolve()
    })

    expect(authClient.organization.create).not.toHaveBeenCalled()
  })

  it("ignores a completed mutation from a previous dialog opening", async () => {
    const user = userEvent.setup()
    const creation = Promise.withResolvers<unknown>()
    const authClient = createOrganizationAuthClient(() => creation.promise)
    const onOpenChange = vi.fn<(...args: unknown[]) => void>()
    const { rerenderDialog } = renderCreateOrganizationDialog({
      authClient,
      onOpenChange
    })

    await user.type(screen.getByLabelText("Name"), "Acme")
    await user.click(
      screen.getByRole("button", { name: "Create organization" })
    )
    await waitFor(() => {
      expect(authClient.organization.create).toHaveBeenCalledTimes(1)
    })

    rerenderDialog(false)
    rerenderDialog(true)
    await act(() => {
      creation.resolve({ data: {}, error: null })
      return Promise.resolve()
    })

    expect(onOpenChange).not.toHaveBeenCalled()
  })
})

describe("<OrganizationProfile />", () => {
  it("keeps the loaded name and slug after permissions resolve", async () => {
    let resolvePermission!: (result: { success: boolean }) => void
    const permission = new Promise<{ success: boolean }>((resolve) => {
      resolvePermission = resolve
    })
    const authClient = {
      getSession: vi.fn<() => Promise<{ user: { id: string } }>>(() =>
        Promise.resolve({ user: { id: "user" } })
      ),
      organization: {
        getFullOrganization: vi.fn<
          () => Promise<{ id: string; name: string; slug: string }>
        >(() => Promise.resolve({ id: "org", name: "Acme", slug: "acme" })),
        hasPermission: vi.fn<() => Promise<{ success: boolean }>>(
          () => permission
        )
      }
    } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]
    render(
      <AuthProvider
        authClient={authClient}
        navigate={() => {}}
        queryClient={createTestQueryClient()}
        plugins={[
          organizationPlugin({ slug: "acme", logo: { enabled: false } })
        ]}
      >
        <OrganizationProfile />
      </AuthProvider>
    )
    const name = await screen.findByDisplayValue("Acme")
    expect(name).toBeDisabled()

    // The permission result renders the form again without a new organization.
    resolvePermission({ success: true })
    await waitFor(() => expect(name).toBeEnabled())
    expect(name).toHaveValue("Acme")
    expect(screen.getByLabelText("Slug")).toHaveValue("acme")
  })

  it("preserves the existing slug when renaming an organization with hidden slugs", async () => {
    const user = userEvent.setup()
    const update = vi.fn<() => Promise<Record<string, never>>>(() =>
      Promise.resolve({})
    )
    const authClient = {
      getSession: vi.fn<() => Promise<{ user: { id: string } }>>(() =>
        Promise.resolve({
          user: { id: "user" }
        })
      ),
      organization: {
        getFullOrganization: vi.fn<
          () => Promise<{ id: string; name: string; slug: string }>
        >(() =>
          Promise.resolve({
            id: "org",
            name: "Acme",
            slug: "original-slug"
          })
        ),
        hasPermission: vi.fn<() => Promise<{ success: boolean }>>(() =>
          Promise.resolve({
            success: true
          })
        ),
        update
      }
    } as unknown as Parameters<typeof AuthProvider>[0]["authClient"]
    render(
      <AuthProvider
        authClient={authClient}
        navigate={() => {}}
        queryClient={createTestQueryClient()}
        plugins={[
          organizationPlugin({
            slug: "original-slug",
            hideSlug: true,
            logo: { enabled: false }
          })
        ]}
      >
        <OrganizationProfile />
      </AuthProvider>
    )
    const name = await screen.findByDisplayValue("Acme")
    await waitFor(() => expect(name).toBeEnabled())
    expect(screen.queryByLabelText("Slug")).not.toBeInTheDocument()
    await user.clear(name)
    await user.type(name, "Renamed")
    await user.click(screen.getByRole("button", { name: "Save changes" }))
    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: "org",
          data: { name: "Renamed" }
        })
      )
    })
  })
})

describe("<OrganizationSwitcher />", () => {
  it.each([
    {
      localHideSlug: undefined,
      pluginHideSlug: undefined,
      expectedHidden: true
    },
    { localHideSlug: true, pluginHideSlug: false, expectedHidden: true },
    { localHideSlug: false, pluginHideSlug: true, expectedHidden: false }
  ])(
    "passes its resolved slug visibility to the create dialog: %j",
    async ({ localHideSlug, pluginHideSlug, expectedHidden }) => {
      const user = userEvent.setup()
      render(
        <AuthProvider
          authClient={createOrganizationScopeAuthClient()}
          navigate={() => {}}
          queryClient={createTestQueryClient()}
          plugins={[
            organizationPlugin({
              slug: "acme",
              ...(pluginHideSlug !== undefined && { hideSlug: pluginHideSlug })
            })
          ]}
        >
          <OrganizationSwitcher hideSlug={localHideSlug} />
        </AuthProvider>
      )

      const trigger = screen.getByRole("button", { name: "Organization" })
      await waitFor(() => expect(trigger).toBeEnabled())
      await user.click(trigger)
      await user.click(
        await screen.findByRole("menuitem", { name: "Create organization" })
      )
      await screen.findByLabelText("Name")

      expect(screen.queryByLabelText("Slug") === null).toBe(expectedHidden)
    }
  )
})

describe("organization creation controls", () => {
  it.each([
    {
      allowOrganizationCreation: undefined,
      hideCreate: undefined,
      shown: true
    },
    { allowOrganizationCreation: false, hideCreate: undefined, shown: false },
    { allowOrganizationCreation: true, hideCreate: true, shown: false },
    { allowOrganizationCreation: false, hideCreate: false, shown: true }
  ])(
    "shows the switcher's create item only when allowed: %j",
    async ({ allowOrganizationCreation, hideCreate, shown }) => {
      const user = userEvent.setup()
      render(
        <AuthProvider
          authClient={createOrganizationScopeAuthClient()}
          navigate={() => {}}
          queryClient={createTestQueryClient()}
          plugins={[
            organizationPlugin({
              ...(allowOrganizationCreation !== undefined && {
                allowOrganizationCreation
              })
            })
          ]}
        >
          <OrganizationSwitcher
            {...(hideCreate !== undefined && { hideCreate })}
          />
        </AuthProvider>
      )

      const trigger = screen.getByRole("button", { name: "Organization" })
      await waitFor(() => expect(trigger).toBeEnabled())
      await user.click(trigger)
      await screen.findByRole("menu")

      expect(
        screen.queryByRole("menuitem", { name: "Create organization" }) !== null
      ).toBe(shown)
    }
  )

  it.each([
    { allowOrganizationCreation: undefined, shown: true },
    { allowOrganizationCreation: false, shown: false }
  ])(
    "shows the empty state's create button only when allowed: %j",
    ({ allowOrganizationCreation, shown }) => {
      render(
        <AuthProvider
          authClient={createOrganizationScopeAuthClient()}
          navigate={() => {}}
          queryClient={createTestQueryClient()}
          plugins={[
            organizationPlugin({
              ...(allowOrganizationCreation !== undefined && {
                allowOrganizationCreation
              })
            })
          ]}
        >
          <OrganizationsEmpty onCreatePress={() => {}} />
        </AuthProvider>
      )

      expect(screen.getByText("No organizations")).toBeInTheDocument()
      expect(
        screen.queryByRole("button", { name: "Create organization" }) !== null
      ).toBe(shown)
    }
  )
})

describe("<InviteMemberDialog />", () => {
  it.each([false, true])(
    "loads teams only when enabled (teams: %s)",
    async (teams) => {
      const authClient = createOrganizationScopeAuthClient()
      const queryClient = createTestQueryClient()
      render(
        <AuthProvider
          authClient={authClient}
          navigate={() => {}}
          queryClient={queryClient}
          plugins={[organizationPlugin({ slug: "acme", teams })]}
        >
          <InviteMemberDialog isOpen onOpenChange={() => {}} />
        </AuthProvider>
      )

      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Invite member" })
        ).toBeEnabled()
      )
      await waitFor(() => {
        expect(queryClient.isFetching()).toBe(0)
      })
      expect(authClient.organization.listTeams).toHaveBeenCalledTimes(
        teams ? 1 : 0
      )
    }
  )
})
