import { AuthSettings } from "@better-auth-ui/effect-ui"
import { createAuthClient } from "better-auth/client"
import { Effect, Fiber, Layer, Option, Scope } from "effect"
import type * as HtmlModule from "effect/ui/html"
import { beforeEach, expect, it, vi } from "vitest"
import {
  ReadOrganizationPeople,
  ReadRecipientInvitations,
  organizationCommandsLive,
  organizationPlugin,
  readOrganizationOptions
} from "./components/auth/organization"
import {
  OrganizationLifecycleEvent,
  ReadOrganizationLifecycle,
  RunOrganizationLifecycleAction
} from "./components/auth/organization/lifecycle-commands"
import { ReadOrganizationProfile } from "./components/auth/organization/profile-commands"
import {
  mountOrganizationContext,
  mountOrganizations
} from "./mount-organizations"

const mounts: {
  scope: Scope.Scope
  container: Element
  onEmit?: (event: unknown) => void
  props: unknown
  services: boolean[]
  options: { readonly slug?: string | null; readonly slugPrefix: string }
}[] = []
const finalized: Element[] = []

beforeEach(() => {
  mounts.length = 0
  finalized.length = 0
})

vi.mock("effect/ui/html", async (importOriginal) => {
  const original = await importOriginal<typeof HtmlModule>()
  return {
    ...original,
    BrowserHost: {
      ...original.BrowserHost,
      mountEffect: (
        _component: unknown,
        props: unknown,
        container: Element,
        { onEmit }: { onEmit: (event: unknown) => void }
      ) =>
        Effect.gen(function* () {
          const scope = yield* Scope.Scope
          const profile = yield* Effect.serviceOption(ReadOrganizationProfile)
          const people = yield* Effect.serviceOption(ReadOrganizationPeople)
          const recipient = yield* Effect.serviceOption(
            ReadRecipientInvitations
          )
          const lifecycle = yield* Effect.serviceOption(
            ReadOrganizationLifecycle
          )
          const action = yield* Effect.serviceOption(
            RunOrganizationLifecycleAction
          )
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              finalized.push(container)
            })
          )
          const settings = yield* AuthSettings
          mounts.push({
            scope,
            props,
            container,
            onEmit,
            options: readOrganizationOptions(settings),
            services: [
              Option.isSome(profile),
              Option.isSome(people),
              Option.isSome(recipient),
              Option.isSome(lifecycle),
              Option.isSome(action)
            ]
          })
          return { setProps: () => undefined }
        })
    }
  }
})

it("shares the organization service scope and disposes both mounts on interruption", async () => {
  const root = { dataset: {} } as HTMLElement
  const slot = { className: "" } as HTMLElement
  const headerAccount = {
    previousElementSibling: null,
    before: vi.fn<(element: Element) => void>()
  } as unknown as HTMLElement
  vi.stubGlobal("document", { createElement: () => slot })
  vi.stubGlobal("window", {
    location: new URL("http://localhost/settings/organizations")
  })
  try {
    const layer = Layer.merge(
      organizationCommandsLive,
      AuthSettings.layer({
        authClient: createAuthClient({ baseURL: "http://localhost" }),
        plugins: [organizationPlugin({ slug: "opened-b", slugPrefix: "" })]
      })
    )
    const fiber = mountOrganizations({ root, headerAccount, layer })
    try {
      await vi.waitFor(() => {
        expect(mounts).toHaveLength(2)
      })
      expect(mounts.map(({ services }) => services)).toStrictEqual([
        [true, true, true, true, true],
        [true, true, true, true, true]
      ])
      expect(mounts.map(({ options }) => options)).toStrictEqual([
        { slug: "opened-b", slugPrefix: "" },
        { slug: "opened-b", slugPrefix: "" }
      ])
      expect(mounts[0]?.scope).toBe(mounts[1]?.scope)
      expect(finalized).toHaveLength(0)
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber))
    }
    expect(finalized).toHaveLength(2)
    expect(finalized).toContain(root)
    expect(finalized).toContain(slot)
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each([undefined, false, true])(
  "derives the Roles link and matrix labels from the opened root (%s)",
  async (enabled) => {
    const permissions = {
      project: { label: "Projects", actions: { read: "View project" } }
    }
    const layer = Layer.merge(
      organizationCommandsLive,
      AuthSettings.layer({
        authClient: createAuthClient({ baseURL: "http://localhost" }),
        plugins: [
          organizationPlugin({
            ...(enabled === undefined
              ? {}
              : { dynamicAccessControl: { enabled, permissions } }),
            viewPaths: { organization: { roles: "access" } }
          })
        ]
      })
    )
    const root = {
      dataset: {
        organizationContext: encodeURIComponent(
          JSON.stringify({ id: "opened", name: "Opened", slug: "north" })
        )
      },
      replaceChildren: () => undefined
    } as unknown as HTMLElement
    vi.stubGlobal("document", {})
    const fiber = mountOrganizationContext({
      root,
      headerAccount: null,
      page: "settings",
      layer
    })
    if (!fiber) throw new Error("Expected an opened organization")
    try {
      await vi.waitFor(() => {
        expect(mounts).toHaveLength(1)
      })
      const props = mounts[0]?.props
      if (!props || typeof props !== "object")
        throw new Error("Expected organization props")
      const roleProps = Object.fromEntries(
        Object.entries(props).filter(
          ([key]) => key === "rolesHref" || key === "permissionLabels"
        )
      )
      expect(roleProps).toStrictEqual(
        enabled
          ? {
              rolesHref: "/organization/@north/access",
              permissionLabels: permissions
            }
          : {}
      )
    } finally {
      await Effect.runPromise(Fiber.interrupt(fiber))
      vi.unstubAllGlobals()
    }
  }
)

it("only replaces the current opened settings route for a live, matching completion", async () => {
  const organization = { id: "opened-id", name: "Opened B", slug: "opened-b" }
  const detailRoot = () =>
    ({
      dataset: {
        organizationContext: encodeURIComponent(JSON.stringify(organization))
      },
      replaceChildren: () => undefined
    }) as unknown as HTMLElement
  const root = detailRoot()
  const nextRoot = detailRoot()
  const slot = { className: "" } as HTMLElement
  const headerAccount = {
    previousElementSibling: null,
    before: vi.fn<(element: Element) => void>()
  } as unknown as HTMLElement
  const opened = "/organization/~opened-b/profile"
  const replace = vi.fn<(href: string) => void>()
  const location = { origin: "http://localhost", pathname: opened, replace }
  vi.stubGlobal("document", { createElement: () => slot })
  vi.stubGlobal("window", { location })
  const completion = OrganizationLifecycleEvent.Completed({
    organizationId: organization.id,
    action: "leave"
  })
  const layer = Layer.merge(
    organizationCommandsLive,
    AuthSettings.layer({
      authClient: createAuthClient({ baseURL: "http://localhost" }),
      plugins: [
        organizationPlugin({
          slug: organization.slug,
          slugPrefix: "~",
          viewPaths: {
            settings: { organizations: "workspaces" },
            organization: { settings: "profile" }
          }
        })
      ]
    })
  )
  const settings = { layer, page: "settings" } as const

  try {
    const first = mountOrganizationContext({ ...settings, root, headerAccount })
    if (!first) throw new Error("Expected the settings instance to mount")
    try {
      await vi.waitFor(() => {
        expect(mounts.map(({ container }) => container)).toStrictEqual([
          slot,
          root
        ])
      })
      expect(mounts[0]?.scope).toBe(mounts[1]?.scope)
      expect(mounts[1]?.services).toStrictEqual([true, true, true, true, true])
      const emit = mounts[1]?.onEmit
      if (!emit) throw new Error("Expected the settings event receiver")
      emit(
        OrganizationLifecycleEvent.Completed({
          ...completion,
          organizationId: "active-id"
        })
      )
      location.pathname = "/organization/~active-a/profile"
      emit(completion)
      expect(replace).not.toHaveBeenCalled()
    } finally {
      await Effect.runPromise(Fiber.interrupt(first))
    }
    expect(finalized).toStrictEqual(expect.arrayContaining([root, slot]))
    expect(finalized).toHaveLength(2)

    location.pathname = opened
    mounts[1]?.onEmit?.(completion)
    expect(replace).not.toHaveBeenCalled()
    const next = mountOrganizationContext({
      ...settings,
      root: nextRoot,
      headerAccount: null
    })
    if (!next) throw new Error("Expected the new settings instance to mount")
    try {
      await vi.waitFor(() => {
        expect(mounts[2]?.container).toBe(nextRoot)
      })
      expect(mounts[2]?.scope).not.toBe(mounts[1]?.scope)
      mounts[2]?.onEmit?.(completion)
      mounts[2]?.onEmit?.(completion)
      expect(replace).toHaveBeenCalledExactlyOnceWith("/settings/workspaces")
    } finally {
      await Effect.runPromise(Fiber.interrupt(next))
    }
    expect(finalized).toHaveLength(3)
    expect(finalized).toContain(nextRoot)
  } finally {
    vi.unstubAllGlobals()
  }
})
