import { Effect, Layer, Redacted, Schema } from "effect"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Menu, MenuEvents } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, expectTypeOf, it, vi } from "vitest"
import { ChangeOrganizationLogo } from "./components/auth/organization/change-organization-logo"
import {
  organizationPlugin as installedPlugin,
  readOrganizationOptions
} from "./components/auth/organization/organization-plugin"
import {
  organizationLogoOptionsField,
  organizationLogoSettingsField
} from "./components/auth/organization/profile-definition"
import { OrganizationProfileEditor } from "./components/auth/organization/profile-editor"
import { organizationPlugin as routePlugin } from "./organization-route-config"
import {
  organizationProfileCommandsLayer,
  OrganizationProfileEvent,
  type OrganizationProfileData,
  ProfileResult,
  ReadOrganizationProfile,
  SetOrganizationLogo,
  UpdateOrganizationProfile
} from "./components/auth/organization/profile-commands"

const profile = {
  id: "north-id",
  name: "North Studio",
  slug: "north-studio",
  logo: null,
  canUpdate: true
} satisfies OrganizationProfileData
const props = { organizationId: profile.id }
const logo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=="
const confirmed = (value: OrganizationProfileData) =>
  ProfileResult.Confirmed({ profile: Redacted.make(value) })
const changed = (value: OrganizationProfileData) =>
  OrganizationProfileEvent.ProfileChanged({ profile: Redacted.make(value) })
const button = (name: string) => HtmlLocator.role("button", { name })
const name = HtmlLocator.label("Name", { exact: true })
const slug = HtmlLocator.label("Slug", { exact: true })
const save = button("Save changes")
const change = button("Change logo")
const alert = HtmlLocator.role("alert")
const status = HtmlLocator.role("status")
const form = HtmlLocator.role("form", { name: "Organization profile" })

it("types the installed plugin's callback according to the selected format", () => {
  const omitted = installedPlugin({
    logo: {
      resize(file, _size, extension) {
        expectTypeOf(extension).toEqualTypeOf<"png">()
        return Promise.resolve(file)
      }
    }
  })
  const png = installedPlugin({
    logo: {
      extension: "png",
      resize(file, _size, extension) {
        expectTypeOf(extension).toEqualTypeOf<"png">()
        return Promise.resolve(file)
      }
    }
  })
  const webp = installedPlugin({
    logo: {
      extension: "webp",
      resize(file, _size, extension) {
        expectTypeOf(extension).toEqualTypeOf<"webp">()
        return Promise.resolve(file)
      }
    }
  })
  expect(omitted.logo?.extension).toBeUndefined()
  expect(png.logo?.extension).toBe("png")
  expect(webp.logo?.extension).toBe("webp")
})

it("cannot round-trip the client resize through route data or JSON props", () => {
  const resize = vi.fn<(file: File) => Promise<File>>((file) =>
    Promise.resolve(file)
  )
  const configured = { logo: { extension: "webp" as const, size: 128, resize } }
  expect(routePlugin(configured).logo).toStrictEqual({
    extension: "webp",
    size: 128
  })

  const routeData = Schema.Struct(organizationLogoSettingsField)
  const input = {
    logo: {
      extension: "webp",
      size: 128,
      resize: "() => new File([], 'logo.webp')"
    }
  }
  expect(Schema.decodeUnknownSync(routeData)(input)).toStrictEqual({
    logo: { extension: "webp", size: 128 }
  })

  const clientProps = Schema.Struct(organizationLogoOptionsField)
  expect(Schema.decodeUnknownSync(clientProps)(configured).logo?.resize).toBe(
    resize
  )
  const json = Schema.toCodecJson(clientProps)
  expect(() => Schema.encodeSync(json)(configured)).toThrow(
    "Logo resize is client-only"
  )
  expect(() => Schema.decodeUnknownSync(json)(input)).toThrow(
    "Logo resize is client-only"
  )
  expect(resize).not.toHaveBeenCalled()
})

it("carries upload and delete only in installed client props, never route or JSON data", () => {
  const upload = vi.fn<(file: File) => Promise<string>>(() =>
    Promise.resolve("")
  )
  const remove = vi.fn<(previousLogo: string) => Promise<void>>(() =>
    Promise.resolve()
  )
  const configured = { logo: { size: 32, upload, delete: remove } }
  const plugin = installedPlugin(configured)
  expect(readOrganizationOptions({ plugins: [plugin] }).logo).toStrictEqual(
    configured.logo
  )
  const routeData = Schema.Struct(organizationLogoSettingsField)
  expect(routePlugin(configured).logo).toStrictEqual({ size: 32 })
  expect(
    Schema.decodeUnknownSync(routeData)({
      logo: { size: 32, upload: "code", delete: "code" }
    })
  ).toStrictEqual({ logo: { size: 32 } })
  const client = Schema.Struct(organizationLogoOptionsField)
  expect(Schema.decodeUnknownSync(client)(configured)).toStrictEqual(configured)
  const json = Schema.toCodecJson(client)
  const settings = { logo: { extension: "webp" as const, size: 32 } }
  expect(Schema.encodeSync(json)(settings)).toStrictEqual(settings)
  expect(Schema.decodeUnknownSync(json)(settings)).toStrictEqual(settings)
  for (const [key, callback] of [
    ["upload", upload],
    ["delete", remove]
  ] as const) {
    expect(() =>
      Schema.encodeSync(json)({ logo: { [key]: callback } })
    ).toThrow("Logo callbacks are client-only")
    expect(() =>
      Schema.decodeUnknownSync(json)({ logo: { [key]: "code" } })
    ).toThrow("Logo callbacks are client-only")
  }
  expect(upload).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
})

it.each([undefined, true, false])(
  "shows the profile logo row while loading and after confirmation unless disabled (%s)",
  (logoEnabled) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
            ...props,
            mode: "profile",
            ...(logoEnabled === undefined ? {} : { logoEnabled })
          })
          const logoLabel = Locator.text("Logo", { exact: true })
          const image = HtmlLocator.role("img", { name: "North Studio logo" })
          scene.expectExact(ReadOrganizationProfile.make(props))
          scene.expect(save).toBeDisabled()
          if (logoEnabled === false) {
            scene.expect(logoLabel).toBeAbsent()
            scene.expect(change).toBeAbsent()
          } else {
            scene.expect(logoLabel).toHaveText("Logo")
            scene.expect(change).toBeDisabled()
          }
          scene
            .resolve(ReadOrganizationProfile, confirmed({ ...profile, logo }))
            .expect(name)
            .toHaveValue(profile.name)
            .expect(slug)
            .toHaveValue("")
            .expectExact()
          if (logoEnabled === false) {
            scene.expect(logoLabel).toBeAbsent()
            scene.expect(change).toBeAbsent()
            scene.expect(image).toBeAbsent()
          } else {
            scene.expect(logoLabel).toHaveText("Logo")
            scene.expect(image).toHaveAttribute("src", logo)
          }
          expect(scene.current.emitted).toStrictEqual([])
        })
      )
    )
)

it.each([undefined, { enabled: true }, { enabled: false, size: -1 }])(
  "only mounts and reads for an enabled standalone logo row (%j)",
  (logoOptions) => {
    const read = vi.fn<() => Effect.Effect<typeof ProfileResult.Type>>(() =>
      Effect.succeed(confirmed({ ...profile, logo }))
    )
    const logoLabel = Locator.text("Logo", { exact: true })
    const image = HtmlLocator.role("img", { name: "North Studio logo" })
    return Effect.runPromise(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(ChangeOrganizationLogo, {
          ...props,
          ...(logoOptions === undefined
            ? {}
            : { organizationOptions: { logo: logoOptions } })
        })
        if (logoOptions?.enabled === false) {
          yield* play.expect(logoLabel).toBeAbsent()
          yield* play.expect(change).toBeAbsent()
          yield* play.expect(status).toBeAbsent()
          yield* play.expect(image).toBeAbsent()
        } else {
          yield* play.expect(logoLabel).toHaveText("Logo")
          yield* play.expect(image).toHaveAttribute("src", logo)
        }
        expect(read).toHaveBeenCalledTimes(
          logoOptions?.enabled === false ? 0 : 1
        )
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            TestHost.layer(),
            organizationProfileCommandsLayer({
              read,
              update: () => Effect.die("Unexpected profile update"),
              setLogo: () => Effect.die("Unexpected logo update")
            })
          )
        ),
        Effect.scoped
      )
    )
  }
)

it("retries profile reads, validates before submitting, and only emits a confirmed matching identity", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
          ...props,
          mode: "profile"
        })
        scene
          .expectExact(ReadOrganizationProfile.make(props))
          .expect(save)
          .toBeDisabled()
          .expect(name)
          .toBeAbsent()
          .resolve(
            ReadOrganizationProfile,
            confirmed({ ...profile, id: "other-id" })
          )
          .expect(alert)
          .toHaveText("Could not load the organization profile.")
          .click(button("Try again"))
          .expectExact(ReadOrganizationProfile.make(props))
          .resolve(ReadOrganizationProfile, confirmed(profile))
          .expect(name)
          .toHaveValue(profile.name)
          .expect(slug)
          .toHaveValue("")
          .type(slug, "---")
          .submit(form)
          .expectExact()
          .expect(slug)
          .toHaveAttribute("aria-invalid", "true")
          .type(slug, "")
          .type(name, " ")
          .submit(form)
          .expectExact()
          .expect(alert)
          .toHaveText("Enter a name and a valid slug.")
          .expect(name)
          .toHaveAttribute("aria-invalid", "true")
          .type(name, "  North HQ  ")
          .type(slug, "North HQ")
          .expect(slug)
          .toHaveValue("north-hq")
          .submit(form)
          .expectExact(
            UpdateOrganizationProfile.make({
              ...props,
              name: "North HQ",
              slug: "north-hq"
            })
          )
          .expect(slug)
          .toHaveValue("north-hq")
          .expect(name)
          .toHaveValue("  North HQ  ")
          .expect(button("Saving…"))
          .toBeDisabled()
          .expect(change)
          .toBeDisabled()
          .resolve(UpdateOrganizationProfile, ProfileResult.SlugTaken())
          .expect(alert)
          .toHaveText("That slug is already in use.")
          .expect(slug)
          .toHaveAttribute("aria-invalid", "true")
          .expect(name)
          .toHaveValue("  North HQ  ")
          .submit(form)
          .resolve(
            UpdateOrganizationProfile,
            confirmed({ ...profile, id: "other-id", name: "Wrong" })
          )
          .expect(alert)
          .toHaveText("Could not update the organization. Try again.")
          .expect(name)
          .toHaveValue("  North HQ  ")
        expect(scene.current.emitted).toStrictEqual([])
        const next = { ...profile, name: "North HQ", slug: "north-hq" }
        scene
          .submit(form)
          .resolve(UpdateOrganizationProfile, confirmed(next))
          .emitted(changed(next))
          .expect(status)
          .toHaveText("Organization updated successfully")
          .expect(name)
          .toHaveValue(next.name)
          .expect(slug)
          .toHaveValue("")
      })
    )
  ))

it("renders read-only profile values without mutation controls and omits the hidden slug from a save", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const readOnlyScene = yield* HtmlScene.make(OrganizationProfileEditor, {
          ...props,
          mode: "profile"
        })
        readOnlyScene
          .resolve(
            ReadOrganizationProfile,
            confirmed({ ...profile, logo, canUpdate: false })
          )
          .expect(name)
          .toHaveValue(profile.name)
          .expect(name)
          .toBeDisabled()
          .expect(slug)
          .toBeDisabled()
          .expect(HtmlLocator.role("img", { name: "North Studio logo" }))
          .toHaveAttribute("src", logo)
          .expect(change)
          .toBeAbsent()
          .expect(save)
          .toBeAbsent()
          .expectExact()
        expect(readOnlyScene.current.emitted).toStrictEqual([])
        const hiddenSlugScene = yield* HtmlScene.make(
          OrganizationProfileEditor,
          { ...props, mode: "profile", hideSlug: true }
        )
        hiddenSlugScene
          .resolve(ReadOrganizationProfile, confirmed(profile))
          .expect(slug)
          .toBeAbsent()
          .type(name, "North HQ")
          .click(save)
          .expectExact(
            UpdateOrganizationProfile.make({ ...props, name: "North HQ" })
          )
          .resolve(UpdateOrganizationProfile, ProfileResult.Forbidden())
          .expect(alert)
          .toHaveText("You do not have permission to update this organization.")
          .expect(name)
          .toBeDisabled()
          .expect(save)
          .toBeAbsent()
        expect(hiddenSlugScene.current.emitted).toStrictEqual([])
      })
    )
  ))

const billingCodeField = {
  name: "billingCode",
  type: "string",
  label: "Fixture code",
  defaultValue: "SYNTHETIC-DEFAULT"
} as const
const billingCode = HtmlLocator.label(billingCodeField.label)

it("uses the scoped code, submits null to clear, and rejects a mismatched confirmation", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
        ...props,
        mode: "profile",
        billingCodeField,
        hideSlug: true
      })
      const original = { ...profile, billingCode: "SYNTHETIC-42" }
      const cleared = { ...profile, billingCode: null }
      const update = UpdateOrganizationProfile.make({
        ...props,
        name: profile.name,
        billingCode: null
      })
      scene
        .resolve(ReadOrganizationProfile, confirmed(original))
        .expect(billingCode)
        .toHaveValue("SYNTHETIC-42")
        .type(billingCode, "")
        .submit(form)
        .expectExact(update)
        .resolve(UpdateOrganizationProfile, confirmed(original))
        .expect(alert)
        .toHaveText("Could not update the organization. Try again.")
        .expect(billingCode)
        .toHaveValue("")
      expect(scene.current.emitted).toStrictEqual([])
      scene
        .submit(form)
        .expectExact(update)
        .resolve(UpdateOrganizationProfile, confirmed(cleared))
        .emitted(changed(cleared))
        .expect(billingCode)
        .toHaveValue("")
      scene
        .submit(form)
        .expectExact(
          UpdateOrganizationProfile.make({ ...props, name: profile.name })
        )
        .resolve(UpdateOrganizationProfile, confirmed(cleared))
        .emitted(changed(cleared))
    }).pipe(Effect.scoped)
  ))

it("omits a read-only code and preserves an unsaved editable code across a logo mutation", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const original = { ...profile, logo, billingCode: "SYNTHETIC-42" }
      const readOnlyScene = yield* HtmlScene.make(OrganizationProfileEditor, {
        ...props,
        mode: "profile",
        billingCodeField: { ...billingCodeField, readOnly: true }
      })
      readOnlyScene
        .resolve(ReadOrganizationProfile, confirmed(original))
        .expect(billingCode)
        .toHaveAttribute("readonly", "")
        .type(billingCode, "SYNTHETIC-DRAFT")
        .submit(form)
        .expectExact(
          UpdateOrganizationProfile.make({
            ...props,
            name: profile.name
          })
        )
      expect(readOnlyScene.current.emitted).toStrictEqual([])
      readOnlyScene
        .resolve(UpdateOrganizationProfile, confirmed(original))
        .emitted(changed(original))
        .expect(billingCode)
        .toHaveValue("SYNTHETIC-42")

      const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
        ...props,
        mode: "profile",
        billingCodeField
      })
      scene
        .resolve(ReadOrganizationProfile, confirmed(original))
        .type(billingCode, "SYNTHETIC-DRAFT")
        .type(slug, "new-studio")
        .childEmit(
          Menu,
          "logo-menu",
          MenuEvents.RequestedOpen({
            reason: "list-navigation",
            triggerId: null
          })
        )
        .childEmit(Menu, "logo-menu", MenuEvents.Picked({ value: "delete" }))
        .expectExact(SetOrganizationLogo.make({ ...props, logo: null }))
        .resolve(SetOrganizationLogo, confirmed({ ...original, logo: null }))
        .emitted(changed({ ...original, logo: null }))
        .expect(slug)
        .toHaveValue("new-studio")
        .expect(billingCode)
        .toHaveValue("SYNTHETIC-DRAFT")
    }).pipe(Effect.scoped)
  ))

it("does not display or submit a scoped code without a descriptor", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
        ...props,
        mode: "profile"
      })
      const current = { ...profile, billingCode: "SYNTHETIC-42" }
      scene
        .resolve(ReadOrganizationProfile, confirmed(current))
        .expect(billingCode)
        .toBeAbsent()
        .submit(form)
        .expectExact(
          UpdateOrganizationProfile.make({
            ...props,
            name: profile.name
          })
        )
      expect(scene.current.emitted).toStrictEqual([])
      scene
        .resolve(UpdateOrganizationProfile, confirmed(current))
        .emitted(changed(current))
        .expect(billingCode)
        .toBeAbsent()
    }).pipe(Effect.scoped)
  ))

const echoedLogo =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4z8AAAAMBAQCc479ZAAAAAElFTkSuQmCC"
const logoImage = HtmlLocator.role("img", { name: "North Studio logo" })
const openLogoMenu = MenuEvents.RequestedOpen({
  reason: "list-navigation",
  triggerId: null
})
const pickDeleteLogo = MenuEvents.Picked({ value: "delete" })
const initialLogoProfile = { ...profile, logo }
const echoedLogoProfile = { ...profile, logo: echoedLogo }

it("adopts a same-organization non-null clear response without a delete hook", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
        ...props,
        mode: "logo"
      })
      scene
        .resolve(ReadOrganizationProfile, confirmed(initialLogoProfile))
        .childEmit(Menu, "logo-menu", openLogoMenu)
        .childEmit(Menu, "logo-menu", pickDeleteLogo)
        .expectExact(SetOrganizationLogo.make({ ...props, logo: null }))
        .resolve(SetOrganizationLogo, confirmed(echoedLogoProfile))
      expect.soft(scene.current.emitted).toEqual([changed(echoedLogoProfile)])
      scene
        .expect(logoImage)
        .toHaveAttribute("src", echoedLogo)
        .emitted(changed(echoedLogoProfile))
        .expectExact()
    }).pipe(Effect.scoped)
  ))

it.each([
  {
    label: "non-null without hook",
    withDelete: false,
    result: echoedLogoProfile,
    expectedLogo: echoedLogo
  },
  {
    label: "non-null with hook",
    withDelete: true,
    result: echoedLogoProfile,
    expectedLogo: logo
  },
  {
    label: "cross-org null with hook",
    withDelete: true,
    result: { ...profile, id: "unrelated-id" },
    expectedLogo: logo
  }
])(
  "does not report a clear or trigger cleanup for $label",
  ({ withDelete, result, expectedLogo }) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const remove = vi.fn<(previousLogo: string) => Promise<void>>(() =>
          Promise.resolve()
        )
        const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
          ...props,
          mode: "logo",
          ...(withDelete && { logo: { delete: remove } })
        })
        scene
          .resolve(ReadOrganizationProfile, confirmed(initialLogoProfile))
          .childEmit(Menu, "logo-menu", openLogoMenu)
          .childEmit(Menu, "logo-menu", pickDeleteLogo)
          .expectExact(SetOrganizationLogo.make({ ...props, logo: null }))
          .resolve(SetOrganizationLogo, confirmed(result))
          .expect(status)
          .toBeAbsent()
          .expect(alert)
          .toHaveText("Could not delete the logo. Try again.")
          .expect(logoImage)
          .toHaveAttribute("src", expectedLogo)
          .expect(change)
          .toBeDisabled(false)
          .expectExact()
        expect(scene.current.emitted).toHaveLength(withDelete ? 0 : 1)
        if (!withDelete) scene.emitted(changed(echoedLogoProfile))
        expect(remove).not.toHaveBeenCalled()
      }).pipe(Effect.scoped)
    )
)

it("removes a standalone logo only after confirmation and does not display external image URLs", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(OrganizationProfileEditor, {
          ...props,
          mode: "logo"
        })
        const image = HtmlLocator.role("img", { name: "North Studio logo" })
        const open = MenuEvents.RequestedOpen({
          reason: "list-navigation",
          triggerId: null
        })
        const remove = MenuEvents.Picked({ value: "delete" })
        scene
          .resolve(ReadOrganizationProfile, confirmed({ ...profile, logo }))
          .expect(image)
          .toHaveAttribute("src", logo)
          .childEmit(Menu, "logo-menu", open)
          .childEmit(Menu, "logo-menu", remove)
          .expectExact(SetOrganizationLogo.make({ ...props, logo: null }))
          .expect(image)
          .toHaveAttribute("src", logo)
          .resolve(SetOrganizationLogo, ProfileResult.Unavailable())
          .expect(alert)
          .toHaveText("Could not delete the logo. Try again.")
          .expect(image)
          .toHaveAttribute("src", logo)
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .childEmit(Menu, "logo-menu", open)
          .childEmit(Menu, "logo-menu", remove)
          .resolve(SetOrganizationLogo, confirmed(profile))
          .emitted(changed(profile))
          .expect(image)
          .toBeAbsent()
          .expect(status)
          .toHaveText("Logo deleted successfully")
        const externalScene = yield* HtmlScene.make(OrganizationProfileEditor, {
          ...props,
          mode: "logo"
        })
        externalScene
          .resolve(
            ReadOrganizationProfile,
            confirmed({
              ...profile,
              logo: "https://example.test/logo.png",
              canUpdate: false
            })
          )
          .expect(image)
          .toBeAbsent()
          .expect(change)
          .toBeAbsent()
          .expectExact()
      })
    )
  ))
