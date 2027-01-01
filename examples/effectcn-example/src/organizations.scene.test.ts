import { Effect, Layer } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { Locator, Scene, TestHost } from "effect/ui/testing"
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing"
import { Menu, MenuEvents } from "effect/ui/kit"
import { expect, it } from "vitest"
import { ReadAccountSettings } from "@better-auth-ui/effect-ui"
import {
  CreateOrganizationDialog,
  CreateOrganizationDialogEvent,
  Organizations,
  OrganizationsEvent,
  OrganizationSwitcher,
  OrganizationSwitcherEvent
} from "./components/auth/organization"
import {
  CreateOrganization,
  organizationCommandsLayer,
  ReadOrganizations,
  SetActiveOrganization,
  SnapshotResult
} from "./components/auth/organization/commands"
import {
  organizationPlugin,
  readOrganizationOptions
} from "./components/auth/organization/organization-plugin"
import { AccountSettings } from "./components/auth/settings/account-settings"
import { PasskeysEnabled } from "./components/auth/security-passkeys/passkeys"
import {
  DeleteEnabled,
  SecuritySettings
} from "./components/auth/settings/security/security-settings"

import { CheckOrganizationSlug } from "./components/auth/organization/organization-slug-check"

const button = (name: string) => HtmlLocator.role("button", { name })
const link = (name: string) => HtmlLocator.role("link", { name })
const create = "Create organization"
const form = HtmlLocator.role("form", { name: create })
const dialog = HtmlLocator.role("dialog", { name: create })
const name = HtmlLocator.label("Name", { exact: true })
const slug = HtmlLocator.label("Slug", { exact: true })
const heading = (label: string) => HtmlLocator.role("heading", { name: label })
const first = { id: "north-id", name: "North Studio", slug: "north-studio" }
const second = { id: "south-id", name: "South Studio", slug: "south-studio" }
const snapshot = {
  organizations: [first, second],
  activeOrganizationId: first.id
}
const loaded = SnapshotResult.Loaded({ snapshot })
const entryPointLayer = Layer.merge(
  TestHost.layer(),
  organizationCommandsLayer({
    create: () => Effect.die("Unexpected create"),
    read: () => Effect.die("Unexpected membership read"),
    switchActive: () => Effect.die("Unexpected switch")
  })
)

it("shows loading and a recoverable read failure without confusing either with empty memberships", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(Organizations, {})
        const createTrigger = Scene.children(
          scene.current.view(),
          CreateOrganizationDialog
        )
        expect(createTrigger.map(({ props }) => props)).toStrictEqual([
          { disabled: true }
        ])
        scene
          .expect(heading("Organizations"))
          .toExist()
          .expect(HtmlLocator.role("status"))
          .toHaveText("Loading organizations…")
          .expect(heading("No organizations"))
          .toBeAbsent()
          .resolve(ReadOrganizations, SnapshotResult.Unavailable())
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Could not load organizations.")
          .expect(heading("No organizations"))
          .toBeAbsent()
          .fire(button("Try again"), "click", {})
          .expectExact(ReadOrganizations)
          .resolve(
            ReadOrganizations,
            SnapshotResult.Loaded({
              snapshot: { organizations: [], activeOrganizationId: null }
            })
          )
          .expect(heading("No organizations"))
          .toExist()
          .expect(HtmlLocator.role("alert"))
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("renders only member settings links and updates them after confirmed creation", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(Organizations, {})
        scene
          .resolve(
            ReadOrganizations,
            SnapshotResult.Loaded({
              snapshot: { organizations: [first], activeOrganizationId: null }
            })
          )
          .expect(link("Manage North Studio"))
          .toHaveAttribute("href", "/organization/@north-studio/settings")
          .expect(link("Manage South Studio"))
          .toBeAbsent()
          .childEmit(
            CreateOrganizationDialog,
            "create",
            CreateOrganizationDialogEvent.OrganizationCreated({ snapshot })
          )
          .emitted(OrganizationsEvent.OrganizationCreated({ snapshot }))
          .expect(link("Manage South Studio"))
          .toHaveAttribute("href", "/organization/@south-studio/settings")
          .expect(button("Invite member"))
          .toBeAbsent()
          .expect(button("Switch organization: North Studio"))
          .toBeAbsent()
        expect(
          Scene.children(scene.current.view(), OrganizationSwitcher)
        ).toHaveLength(0)
      })
    )
  ))

it("validates create without a write, fills and edits the slug, and emits only after confirmation", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(CreateOrganizationDialog, {})
        scene
          .fire(button(create), "click", {})
          .expect(dialog)
          .toExist()
          .fire(form, "submit", {})
          .expectExact()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Enter a name and a valid slug.")
          .fire(name, "input", { value: first.name })
          .expect(slug)
          .toHaveValue(first.slug)
          .fire(slug, "input", { value: "Studio HQ" })
          .expectExact(CheckOrganizationSlug.make({ slug: "studio-hq" }))
          .resolve(CheckOrganizationSlug, "unsupported")
          .fire(name, "input", { value: "New Studio" })
          .expect(slug)
          .toHaveValue("studio-hq")
          .fire(form, "submit", {})
          .expectExact(
            CreateOrganization.make({ name: "New Studio", slug: "studio-hq" })
          )
          .keepPending(CreateOrganization)
          .fire(form, "submit", {})
          .expectExact(
            CreateOrganization.make({ name: "New Studio", slug: "studio-hq" })
          )
          .resolve(CreateOrganization, SnapshotResult.SlugTaken())
          .expect(HtmlLocator.role("alert"))
          .toHaveText("That slug is already in use.")
          .expect(name)
          .toHaveValue("New Studio")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(slug, "input", { value: "studio-new" })
          .resolve(CheckOrganizationSlug, "available")
          .expect(HtmlLocator.role("status"))
          .toHaveText("Slug is available.")
          .fire(form, "submit", {})
          .expectExact(
            CreateOrganization.make({ name: "New Studio", slug: "studio-new" })
          )
          .resolve(CreateOrganization, loaded)
          .emitted(
            CreateOrganizationDialogEvent.OrganizationCreated({ snapshot })
          )
          .expect(dialog)
          .toBeAbsent()
      })
    )
  ))

it("validates a hidden-slug form by name and requests generation only on valid submit", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CreateOrganizationDialog, {
        hideSlug: true
      })
      scene
        .fire(button(create), "click", {})
        .expect(slug)
        .toBeAbsent()
        .fire(form, "submit", {})
        .expectExact()
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Enter an organization name.")
        .fire(name, "input", { value: " 東京 " })
        .fire(form, "submit", {})
        .expectExact(CreateOrganization.make({ name: "東京" }))
        .resolve(CreateOrganization, SnapshotResult.SlugTaken())
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Could not find an available slug. Try again.")
        .expect(name)
        .toHaveValue(" 東京 ")
      expect(scene.current.emitted).toStrictEqual([])
      scene
        .fire(form, "submit", {})
        .expectExact(CreateOrganization.make({ name: "東京" }))
        .resolve(CreateOrganization, loaded)
        .emitted(
          CreateOrganizationDialogEvent.OrganizationCreated({ snapshot })
        )
        .expect(dialog)
        .toBeAbsent()
    }).pipe(Effect.scoped)
  ))

it.each([
  ["defaults", {}, {}, false, true],
  ["shared true", { hideSlug: true }, {}, true, true],
  ["shared false", { hideSlug: false }, {}, false, false],
  ["local false", { hideSlug: true }, { hideSlug: false }, false, false],
  ["local true", { hideSlug: false }, { hideSlug: true }, true, true]
] as const)(
  "opens create dialogs with %s",
  (_, options, local, hidden, switcherHidden) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const organizationOptions = readOrganizationOptions({
          plugins: [organizationPlugin(options)]
        })
        const props = { organizationOptions, ...local }
        const standalone = yield* HtmlPlay.make(CreateOrganizationDialog, props)
        yield* standalone.click(button(create))
        yield* standalone.expect(dialog).toExist()
        yield* hidden
          ? standalone.expect(slug).toBeAbsent()
          : standalone.expect(slug).toExist()

        const list = yield* HtmlPlay.make(Organizations, {
          ...props,
          snapshot: { organizations: [], activeOrganizationId: null }
        })
        expect(list.root.all(button(create))).toHaveLength(2)
        for (const index of [0, 1]) {
          yield* list.click(
            Locator.make(`Create trigger ${index + 1}`, (root) =>
              button(create)
                .all(root)
                .slice(index, index + 1)
            )
          )
          yield* list.expect(dialog).toExist()
          yield* hidden
            ? list.expect(slug).toBeAbsent()
            : list.expect(slug).toExist()
          yield* list.click(button("Cancel"))
        }

        const switcher = yield* HtmlPlay.make(OrganizationSwitcher, {
          ...props,
          snapshot
        })
        yield* switcher.click(button("Switch organization: North Studio"))
        yield* switcher.click(HtmlLocator.role("menuitem", { name: create }))
        yield* switcher.expect(dialog).toExist()
        yield* switcherHidden
          ? switcher.expect(slug).toBeAbsent()
          : switcher.expect(slug).toExist()
      }).pipe(Effect.provide(entryPointLayer), Effect.scoped)
    )
)

const billingCodeField = {
  name: "billingCode",
  type: "string",
  label: "Fixture code",
  defaultValue: "SYNTHETIC-DEFAULT"
} as const
const billingCode = HtmlLocator.label(billingCodeField.label)

it.each([false, true])(
  "preserves the create field on failure (read-only: %s)",
  (readOnly) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(CreateOrganizationDialog, {
          initiallyOpen: true,
          hideSlug: true,
          organizationOptions: {
            modelFields: { organization: [{ ...billingCodeField, readOnly }] }
          }
        })
        scene.expect(billingCode).toHaveValue("SYNTHETIC-DEFAULT")
        if (readOnly) scene.expect(billingCode).toHaveAttribute("readonly", "")
        const expected = CreateOrganization.make({
          name: first.name,
          ...(readOnly ? {} : { billingCode: "SYNTHETIC-42" })
        })
        scene
          .fire(name, "input", { value: first.name })
          .fire(billingCode, "input", { value: "SYNTHETIC-42" })
          .fire(form, "submit", {})
          .expectExact(expected)
          .resolve(CreateOrganization, SnapshotResult.Unavailable())
          .expect(billingCode)
          .toHaveValue(readOnly ? "SYNTHETIC-DEFAULT" : "SYNTHETIC-42")
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(form, "submit", {})
          .expectExact(expected)
          .resolve(CreateOrganization, loaded)
          .emitted(
            CreateOrganizationDialogEvent.OrganizationCreated({ snapshot })
          )
      }).pipe(Effect.scoped)
    )
)

it.each([false, true])(
  "uses resolved legacy or explicit-empty fields at every create trigger (empty: %s)",
  (empty) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const organizationOptions = readOrganizationOptions({
          plugins: [
            organizationPlugin({
              additionalFields: [billingCodeField],
              ...(empty ? { modelFields: { organization: [] } } : {})
            })
          ]
        })
        const list = yield* HtmlPlay.make(Organizations, {
          organizationOptions,
          snapshot: { organizations: [], activeOrganizationId: null }
        })
        expect(list.root.all(button(create))).toHaveLength(2)
        for (const index of [0, 1]) {
          yield* list.click(
            Locator.make(`Create trigger ${index + 1}`, (root) =>
              button(create)
                .all(root)
                .slice(index, index + 1)
            )
          )
          yield* empty
            ? list.expect(billingCode).toBeAbsent()
            : list.expect(billingCode).toHaveValue("SYNTHETIC-DEFAULT")
          yield* list.click(button("Cancel"))
        }
        const switcher = yield* HtmlPlay.make(OrganizationSwitcher, {
          organizationOptions,
          snapshot
        })
        yield* switcher.click(button("Switch organization: North Studio"))
        yield* switcher.click(HtmlLocator.role("menuitem", { name: create }))
        yield* empty
          ? switcher.expect(billingCode).toBeAbsent()
          : switcher.expect(billingCode).toHaveValue("SYNTHETIC-DEFAULT")
      }).pipe(Effect.provide(entryPointLayer), Effect.scoped)
    )
)

it.each([
  ["ORGANIZATION_CREATION_DISABLED", "Organization creation is disabled."],
  ["ORGANIZATION_LIMIT_REACHED", "You have reached the organization limit."]
] as const)("honors %s across all creation entry points", (code, copy) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const creationEligibility = { allowed: false, code } as const
      const standalone = yield* HtmlScene.make(CreateOrganizationDialog, {
        creationEligibility,
        initiallyOpen: true
      })
      standalone.expect(button(create)).toHaveAttribute("disabled", "")
      standalone.expect(dialog).toBeAbsent()
      standalone.expect(Locator.text(copy, { exact: true })).toExist()
      expect(standalone.current.emitted).toStrictEqual([])

      for (const organizations of [[], snapshot.organizations]) {
        const list = yield* HtmlPlay.make(Organizations, {
          snapshot: {
            organizations,
            activeOrganizationId: null,
            creationEligibility
          }
        })
        expect(list.root.all(button(create))).toHaveLength(1)
        yield* list.expect(button(create)).toHaveAttribute("disabled", "")
        yield* list.expect(Locator.text(copy, { exact: true })).toExist()
        yield* list.expect(dialog).toBeAbsent()
        if (organizations.length > 0)
          yield* list.expect(link("Manage North Studio")).toExist()
        else yield* list.expect(heading("No organizations")).toExist()
      }

      const switcher = yield* HtmlPlay.make(OrganizationSwitcher, {
        snapshot: { ...snapshot, creationEligibility }
      })
      yield* switcher.click(button("Switch organization: North Studio"))
      yield* switcher
        .expect(HtmlLocator.role("menuitem", { name: create }))
        .toBeAbsent()
      yield* switcher
        .expect(HtmlLocator.role("menuitem", { name: second.name }))
        .toExist()
      yield* switcher.expect(Locator.text(copy, { exact: true })).toExist()
    }).pipe(Effect.provide(entryPointLayer), Effect.scoped)
  )
)

it("keeps caller restrictions stronger than server allow", () =>
  Effect.runPromise(
    Effect.gen(function* () {
      const eligible = {
        ...snapshot,
        creationEligibility: { allowed: true } as const
      }
      const list = yield* HtmlPlay.make(Organizations, {
        snapshot: eligible,
        createDisabled: true
      })
      yield* list.expect(button(create)).toHaveAttribute("disabled", "")
      const switcher = yield* HtmlPlay.make(OrganizationSwitcher, {
        snapshot: eligible,
        hideCreate: true
      })
      yield* switcher.click(button("Switch organization: North Studio"))
      yield* switcher
        .expect(HtmlLocator.role("menuitem", { name: create }))
        .toBeAbsent()
      const standalone = yield* HtmlScene.make(CreateOrganizationDialog, {
        creationEligibility: eligible.creationEligibility,
        disabled: true
      })
      standalone.expect(button(create)).toHaveAttribute("disabled", "")
      standalone.expect(dialog).toBeAbsent()
      expect(standalone.current.emitted).toStrictEqual([])
    }).pipe(Effect.provide(entryPointLayer), Effect.scoped)
  ))

it.each([
  ["CreationDisabled", "Organization creation is disabled."],
  ["CreationLimitReached", "You have reached the organization limit."]
] as const)(
  "keeps a stale-eligibility %s denial terminal in the open dialog",
  (_tag, copy) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(CreateOrganizationDialog, {
          hideSlug: true
        })
        scene
          .fire(button(create), "click", {})
          .fire(name, "input", { value: first.name })
          .fire(form, "submit", {})
          .expectExact(CreateOrganization.make({ name: first.name }))
          .resolve(CreateOrganization, { _tag })
          .expect(HtmlLocator.role("alert"))
          .toHaveText(copy)
          .expect(name)
          .toHaveValue(first.name)
          .fire(form, "submit", {})
          .expectExact()
        expect(scene.current.emitted).toStrictEqual([])
        scene
          .fire(button("Cancel"), "click", {})
          .expect(dialog)
          .toBeAbsent()
          .emitted(CreateOrganizationDialogEvent.DialogDismissed())
      }).pipe(Effect.scoped)
    )
)

it("switches only after server confirmation and keeps the active choice on rejected writes", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(OrganizationSwitcher, {})
        const menu = "organization-menu"
        const pick = MenuEvents.Picked({ value: `organization:${second.id}` })
        const trigger = button("Switch organization: North Studio")
        scene
          .resolve(ReadOrganizations, loaded)
          .expect(trigger)
          .toHaveAttribute("aria-haspopup", "menu")
          .childEmit(
            Menu,
            menu,
            MenuEvents.RequestedOpen({
              reason: "list-navigation",
              triggerId: null
            })
          )
          .childEmit(Menu, menu, pick)
          .expectExact(
            SetActiveOrganization.make({ organizationId: second.id })
          )
          .emitted(
            OrganizationSwitcherEvent.SwitchPendingChanged({ pending: true })
          )
          .expect(HtmlLocator.role("menuitem", { name: second.name }))
          .toHaveAttribute("aria-disabled", "true")
          .resolve(SetActiveOrganization, SnapshotResult.Unavailable())
          .emitted(
            OrganizationSwitcherEvent.SwitchPendingChanged({ pending: false })
          )
          .expect(button("Switch organization: North Studio"))
          .toExist()
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Could not switch organizations.")
        expect(scene.current.emitted).toStrictEqual([])
        const next = { ...snapshot, activeOrganizationId: second.id }
        scene
          .childEmit(Menu, menu, pick)
          .emitted(
            OrganizationSwitcherEvent.SwitchPendingChanged({ pending: true })
          )
          .resolve(
            SetActiveOrganization,
            SnapshotResult.Loaded({ snapshot: next })
          )
          .emitted(
            OrganizationSwitcherEvent.ActiveOrganizationChanged({
              snapshot: next
            }),
            OrganizationSwitcherEvent.SwitchPendingChanged({ pending: false })
          )
          .expect(button("Switch organization: South Studio"))
          .toHaveAttribute("aria-expanded", "false")
          .resolve(HtmlCommand.Focus, { found: true })
      })
    )
  ))

it("opts Account and Security in without adding organization links to existing mounts", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const account = {
          theme: "system",
          accountHref: "/settings/account"
        } as const
        const security = {
          emailAndPassword: { enabled: false },
          securityHref: "/settings/security"
        }
        const organizationsHref = "/settings/organizations"
        const existingAccount = yield* HtmlScene.make(AccountSettings, account)
        existingAccount
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
          .expect(link("Account"))
          .toHaveAttribute("aria-current", "page")
          .expect(link("Organizations"))
          .toBeAbsent()
        const existingSecurity = yield* HtmlScene.make(
          SecuritySettings,
          security
        )
        existingSecurity
          .resolve(DeleteEnabled, false)
          .resolve(PasskeysEnabled, false)
          .expect(link("Security"))
          .toHaveAttribute("aria-current", "page")
          .expect(link("Organizations"))
          .toBeAbsent()
        const enabledAccount = yield* HtmlScene.make(AccountSettings, {
          ...account,
          organizationsHref
        })
        enabledAccount
          .resolve(ReadAccountSettings, { _tag: "Unavailable" })
          .expect(link("Organizations"))
          .toHaveAttribute("href", organizationsHref)
        const enabledSecurity = yield* HtmlScene.make(SecuritySettings, {
          ...security,
          organizationsHref
        })
        enabledSecurity
          .resolve(DeleteEnabled, false)
          .resolve(PasskeysEnabled, false)
          .expect(link("Organizations"))
          .toHaveAttribute("href", organizationsHref)
        expect(enabledAccount.current.emitted).toStrictEqual([])
        expect(enabledSecurity.current.emitted).toStrictEqual([])
      })
    )
  ))
