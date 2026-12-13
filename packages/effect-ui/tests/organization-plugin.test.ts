import { createAuthClient } from "better-auth/client"
import { Effect } from "effect"
import { expect, expectTypeOf, it, vi } from "vitest"
import { esES } from "../../locales/src/es-ES"
import {
  AuthSettings,
  type AuthLayerOptions,
  organizationAuthViewPaths,
  organizationPlugin,
  readOrganizationOptions,
  readOrganizationPresentation,
  resolveOrganizationAuthViewPaths
} from "../src"

it("exposes the default invitation path and resolves overrides without a plugin instance", () => {
  const viewPaths = { auth: { acceptInvitation: "join-team" } }
  expect(organizationAuthViewPaths).toStrictEqual({
    acceptInvitation: "accept-invitation"
  })
  expect(resolveOrganizationAuthViewPaths()).toStrictEqual(
    organizationAuthViewPaths
  )
  expect(resolveOrganizationAuthViewPaths(viewPaths)).toStrictEqual({
    acceptInvitation: "join-team"
  })
  expect(organizationPlugin({ viewPaths }).authViewPaths).toStrictEqual(
    resolveOrganizationAuthViewPaths(viewPaths)
  )
  for (const acceptInvitation of ["sign-in", "join/team", "", "a".repeat(65)]) {
    expect(() =>
      resolveOrganizationAuthViewPaths({ auth: { acceptInvitation } })
    ).toThrow("Invalid organization view paths")
  }
  expect(organizationPlugin().authViewPaths).toStrictEqual(
    organizationAuthViewPaths
  )
})

it("reads organization options from isolated AuthSettings roots without calling Better Auth", async () => {
  const fetch = vi.fn<() => Promise<never>>(() =>
    Promise.reject(new Error("Unexpected auth request"))
  )
  const authClient = createAuthClient({
    fetchOptions: { customFetchImpl: fetch }
  })
  const read = (plugins: NonNullable<AuthLayerOptions["plugins"]>) =>
    Effect.runPromise(
      AuthSettings.pipe(
        Effect.map(readOrganizationOptions),
        Effect.provide(AuthSettings.layer({ authClient, plugins }))
      )
    )

  expect(organizationPlugin().authViewPaths.acceptInvitation).toBe(
    "accept-invitation"
  )
  expect(
    organizationPlugin({
      viewPaths: { auth: { acceptInvitation: "join-team" } }
    }).authViewPaths.acceptInvitation
  ).toBe("join-team")
  expect(() =>
    organizationPlugin({ viewPaths: { auth: { acceptInvitation: "sign-in" } } })
  ).toThrow("Invalid organization view paths")

  const unrelated = { id: "other", slug: "ignored", slugPrefix: "!" }
  const [configured, personal, defaultPlugin, unconfigured] = await Promise.all(
    [
      read([
        unrelated,
        organizationPlugin({
          slug: "north-studio",
          slugPrefix: "~",
          hideSlug: true,
          logo: { enabled: false },
          viewPaths: {
            auth: { acceptInvitation: "join-team" },
            settings: { organizations: "workspaces" },
            organization: { settings: "profile", people: "members" }
          }
        })
      ]),
      read([
        organizationPlugin({
          slug: null,
          slugPrefix: "",
          hideSlug: false,
          logo: { enabled: true }
        })
      ]),
      read([organizationPlugin()]),
      read([unrelated])
    ]
  )

  expect(configured).toStrictEqual({
    slug: "north-studio",
    slugPrefix: "~",
    hideSlug: true,
    logo: { enabled: false },
    viewPaths: {
      auth: { acceptInvitation: "join-team" },
      settings: { organizations: "workspaces" },
      organization: { settings: "profile", people: "members" }
    }
  })
  expect(personal).toStrictEqual({
    slug: null,
    slugPrefix: "",
    hideSlug: false,
    logo: { enabled: true }
  })
  expect(defaultPlugin).toStrictEqual({ slug: null, slugPrefix: "@" })
  expect(unconfigured).toStrictEqual(defaultPlugin)
  for (const checkSlug of [false, true]) {
    const plugin = organizationPlugin({ checkSlug })
    expect(plugin.checkSlug).toBe(checkSlug)
    expect((await read([plugin])).checkSlug).toBe(checkSlug)
  }
  const invalidCheckSlug = { id: "organization", checkSlug: "false" }
  expect(await read([invalidCheckSlug])).toStrictEqual(defaultPlugin)
  for (const size of [1, 128, 256]) {
    const plugin = organizationPlugin({ logo: { size } })
    expect(plugin.logo).toStrictEqual({ size })
    expect((await read([plugin])).logo).toStrictEqual({ size })
  }
  for (const size of [0, -1, 12.5, 257, Number.NaN, Infinity]) {
    const plugin = organizationPlugin({ logo: { enabled: false, size } })
    expect(plugin.logo).toStrictEqual({ enabled: false })
    expect((await read([plugin])).logo).toStrictEqual({ enabled: false })
  }
  const untypedPlugin = {
    id: "organization",
    logo: { enabled: false, size: "128" }
  }
  expect((await read([untypedPlugin])).logo).toStrictEqual({ enabled: false })
  const resize = vi.fn<(file: File) => Promise<File>>((file) =>
    Promise.resolve(file)
  )
  const withResize = organizationPlugin({ logo: { size: 128, resize } })
  expect(await read([withResize])).toStrictEqual({
    ...defaultPlugin,
    logo: { size: 128, resize }
  })
  expect(await read([organizationPlugin({ logo: { resize } })])).toStrictEqual({
    ...defaultPlugin,
    logo: { resize }
  })
  const untrusted = { id: "organization", logo: { resize: "resize" } }
  expect(await read([untrusted])).toStrictEqual(defaultPlugin)
  expect(await read([organizationPlugin()])).toStrictEqual(defaultPlugin)
  expect(resize).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it("keeps PNG callback typing and preserves the explicit WebP option", () => {
  const omitted = organizationPlugin({
    logo: {
      resize(file, _size, extension) {
        expectTypeOf(extension).toEqualTypeOf<"png">()
        return Promise.resolve(file)
      }
    }
  })
  const png = organizationPlugin({
    logo: {
      extension: "png",
      resize: (file, _size, extension) => {
        expectTypeOf(extension).toEqualTypeOf<"png">()
        return Promise.resolve(file)
      }
    }
  })
  const webp = organizationPlugin({
    logo: {
      extension: "webp",
      size: 128,
      resize: (file, _size, extension) => {
        expectTypeOf(extension).toEqualTypeOf<"webp">()
        return Promise.resolve(file)
      }
    }
  })
  expect(readOrganizationOptions({ plugins: [omitted] }).logo).toStrictEqual({
    resize: omitted.logo?.resize
  })
  expect(readOrganizationOptions({ plugins: [png] }).logo).toStrictEqual({
    extension: "png",
    resize: png.logo?.resize
  })
  expect(readOrganizationOptions({ plugins: [webp] }).logo).toStrictEqual({
    extension: "webp",
    size: 128,
    resize: webp.logo?.resize
  })
  const untrusted = {
    id: "organization",
    logo: { extension: "jpeg", enabled: false }
  }
  expect(readOrganizationOptions({ plugins: [untrusted] }).logo).toStrictEqual({
    enabled: false
  })
})

it("keeps explicit JPG and its literal callback", () => {
  const jpg = organizationPlugin({
    logo: {
      extension: "jpg",
      size: 32,
      resize: (file, _size, extension) => {
        expectTypeOf(extension).toEqualTypeOf<"jpg">()
        return Promise.resolve(file)
      }
    }
  })
  expect(jpg.logo).toMatchObject({ extension: "jpg", size: 32 })
  expect(readOrganizationOptions({ plugins: [jpg] }).logo).toStrictEqual(
    jpg.logo
  )
})

it("keeps inherit as a literal callback policy", () => {
  const inherited = organizationPlugin({
    logo: {
      extension: "inherit",
      size: 32,
      resize: (file, _size, extension) => {
        expectTypeOf(extension).toEqualTypeOf<"inherit">()
        return Promise.resolve(file)
      }
    }
  })
  expect(readOrganizationOptions({ plugins: [inherited] }).logo).toStrictEqual({
    extension: "inherit",
    size: 32,
    resize: inherited.logo?.resize
  })
})

it("keeps client-only upload and delete callbacks through option resolution", () => {
  const plugin = organizationPlugin({
    logo: {
      upload(file) {
        expectTypeOf(file).toEqualTypeOf<File>()
        return Promise.resolve("")
      },
      delete(previousLogo) {
        expectTypeOf(previousLogo).toEqualTypeOf<string>()
        return Promise.resolve()
      }
    }
  })
  expect(readOrganizationOptions({ plugins: [plugin] }).logo).toStrictEqual({
    upload: plugin.logo?.upload,
    delete: plugin.logo?.delete
  })
  const untrusted = { id: "organization", logo: { upload: "code", delete: 1 } }
  expect(readOrganizationOptions({ plugins: [untrusted] }).logo).toBeUndefined()
})

it("resolves permission matrix labels and preserves the optional roles route", () => {
  const permissions = {
    project: { label: "Projects", actions: { publish: "Publish project" } },
    archive: { actions: { read: "View archives" } }
  }
  for (const enabled of [undefined, false, true]) {
    const plugin = organizationPlugin({
      dynamicAccessControl: {
        ...(enabled === undefined ? {} : { enabled }),
        permissions
      },
      viewPaths: { organization: { roles: "access" } }
    })
    const expected = { enabled: enabled ?? true, permissions }
    expect(plugin.dynamicAccessControl).toStrictEqual(expected)
    const resolved = readOrganizationOptions({ plugins: [plugin] })
    expect(resolved.dynamicAccessControl).toStrictEqual(expected)
    expect(resolved.viewPaths?.organization?.roles).toBe("access")
  }
  expect(organizationPlugin().dynamicAccessControl).toBeUndefined()
})

const billingCode = {
  name: "billingCode",
  type: "string",
  label: "Billing code"
} as const

const readModelOptions = (plugin: ReturnType<typeof organizationPlugin>) =>
  readOrganizationOptions({ plugins: [plugin] })

it("resolves organization model fields without merging the legacy list", () => {
  const legacy = { ...billingCode, defaultValue: "legacy", readOnly: true }
  const configured = { ...billingCode, defaultValue: null, readOnly: false }

  expect(
    readModelOptions(organizationPlugin({ additionalFields: [legacy] }))
  ).toStrictEqual({
    slug: null,
    slugPrefix: "@",
    modelFields: { organization: [legacy] }
  })
  expect(
    readModelOptions(
      organizationPlugin({
        slug: "north-studio",
        hideSlug: true,
        modelFields: { organization: [configured] },
        additionalFields: [legacy]
      })
    )
  ).toStrictEqual({
    slug: "north-studio",
    slugPrefix: "@",
    hideSlug: true,
    modelFields: { organization: [configured] }
  })
  expect(
    readModelOptions(
      organizationPlugin({
        modelFields: { organization: [] },
        additionalFields: [legacy]
      })
    ).modelFields
  ).toStrictEqual({ organization: [] })
  expect(
    readModelOptions(organizationPlugin({ modelFields: {} }))
  ).toStrictEqual({
    slug: null,
    slugPrefix: "@"
  })
  expect(
    readModelOptions(
      organizationPlugin({ modelFields: {}, additionalFields: [legacy] })
    ).modelFields
  ).toStrictEqual({ organization: [legacy] })
})

it("keeps model field metadata JSON-safe at the factory and reader boundaries", () => {
  const render = vi.fn<() => void>()
  const field = { ...billingCode, render }
  const configured = organizationPlugin({
    modelFields: { organization: [field] }
  })
  expect(configured.modelFields).toStrictEqual({ organization: [billingCode] })
  expect(JSON.stringify(configured.modelFields)).toBe(
    JSON.stringify({ organization: [billingCode] })
  )

  const rawPlugin = {
    id: "organization",
    modelFields: {
      organization: [
        { ...billingCode, name: "customField" },
        { ...billingCode, type: "number" },
        { ...billingCode, defaultValue: render },
        { ...billingCode, readOnly: "true" },
        { ...billingCode, label: render },
        { ...billingCode, render }
      ],
      team: [billingCode]
    }
  }
  const resolved = readOrganizationOptions({ plugins: [rawPlugin] })
  expect(resolved.modelFields).toStrictEqual({ organization: [billingCode] })
  expect(render).not.toHaveBeenCalled()
})

const presentation = (options: Omit<AuthLayerOptions, "authClient"> = {}) =>
  Effect.runPromise(
    AuthSettings.pipe(
      Effect.map(readOrganizationPresentation),
      Effect.provide(
        AuthSettings.layer({ authClient: createAuthClient(), ...options })
      )
    )
  )

it("resolves English presentation with or without an installed plugin", async () => {
  const english = await presentation({ plugins: [organizationPlugin()] })
  expect(english.localization).toMatchObject({
    acceptInvitationTitle: "Organization invitation",
    invitations: "Invitations",
    accept: "Accept"
  })
  expect(english.roles).toStrictEqual({
    owner: "Owner",
    admin: "Admin",
    member: "Member"
  })
  expect(await presentation()).toStrictEqual(english)
})

it("uses the real Spanish organization section and lets explicit messages win", async () => {
  const spanish = await presentation({
    locale: esES,
    plugins: [
      organizationPlugin({
        localization: { accept: "Confirmar", member: "Integrante" }
      })
    ]
  })
  expect(spanish.localization).toMatchObject({
    acceptInvitationTitle: "Invitación a la organización",
    invitations: "Invitaciones",
    accept: "Confirmar",
    member: "Integrante"
  })
  expect(spanish.roles).toStrictEqual({
    owner: "Propietario",
    admin: "Administrador",
    member: "Integrante"
  })
})

it("replaces built-in roles, applies additional labels last, and leaves unknown roles unmapped", async () => {
  const custom = await presentation({
    locale: esES,
    plugins: [
      organizationPlugin({
        roles: { curator: "Curator", editor: "Editor" },
        additionalRoles: { curator: "Lead curator", guest: "Guest" }
      })
    ]
  })
  expect(custom.roles).toStrictEqual({
    curator: "Lead curator",
    editor: "Editor",
    guest: "Guest"
  })
  expect(Object.hasOwn(custom.roles, "unknown-role")).toBe(false)
  const noRoles = await presentation({
    plugins: [organizationPlugin({ roles: {} })]
  })
  expect(noRoles.roles).toStrictEqual({})
  const extended = await presentation({
    locale: esES,
    plugins: [organizationPlugin({ additionalRoles: { member: "Crew" } })]
  })
  expect(extended.roles).toStrictEqual({
    owner: "Propietario",
    admin: "Administrador",
    member: "Crew"
  })
})
