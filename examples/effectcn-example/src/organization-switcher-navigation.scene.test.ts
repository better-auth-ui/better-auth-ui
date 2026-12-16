import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Menu, MenuEvents } from "effect/ui/kit"
import { expect, it } from "vitest"
import {
  OrganizationSwitcher,
  OrganizationSwitcherEvent
} from "./components/auth/organization/organization-switcher"
import {
  SetActiveOrganization,
  SnapshotResult
} from "./components/auth/organization/commands"

const north = { id: "north-id", name: "North Studio", slug: "north-studio" }
const south = { id: "south-id", name: "South Studio", slug: "south-studio" }
const snapshot = {
  organizations: [north, south],
  activeOrganizationId: north.id
}
const trigger = (name: string) =>
  HtmlLocator.role("button", { name: `Switch organization: ${name}` })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const menu = "organization-menu"
const open = MenuEvents.RequestedOpen({
  reason: "list-navigation",
  triggerId: null
})
const pick = (value: string) => MenuEvents.Picked({ value })

it("links the routed organization’s Manage action to the configured canonical settings route", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(OrganizationSwitcher, {
          snapshot,
          routeSlug: south.slug,
          organizationOptions: {
            slugPrefix: "~",
            viewPaths: { organization: { settings: "preferences" } }
          }
        })
        scene
          .childEmit(Menu, menu, open)
          .expect(item("Manage"))
          .toHaveAttribute("href", "/organization/~south-studio/preferences")
          .expect(item(north.name))
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("keeps the default Manage destination in standalone session mode", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(OrganizationSwitcher, { snapshot })
        scene
          .childEmit(Menu, menu, open)
          .expect(item("Manage"))
          .toHaveAttribute("href", "/organization/@north-studio/settings")
          .expect(item("Personal"))
          .toBeAbsent()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("shows no settings action when hidden or when no organization is active in standalone mode", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const hidden = yield* HtmlScene.make(OrganizationSwitcher, {
          snapshot,
          routeSlug: north.slug,
          hideSettings: true
        })
        hidden
          .childEmit(Menu, menu, open)
          .expect(item("Manage"))
          .toBeAbsent()
          .expect(item("Personal"))
          .toExist()
        const inactive = yield* HtmlScene.make(OrganizationSwitcher, {
          snapshot: { ...snapshot, activeOrganizationId: null }
        })
        inactive
          .childEmit(Menu, menu, open)
          .expect(item("Manage"))
          .toBeAbsent()
          .expect(item("Settings"))
          .toBeAbsent()
        expect(hidden.current.emitted).toStrictEqual([])
        expect(inactive.current.emitted).toStrictEqual([])
      })
    )
  ))

it("shows the opened organization and navigates to a raw slug even if it is already active in the session", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const props = { snapshot, routeSlug: south.slug, slugPrefix: "~" }
        const scene = yield* HtmlScene.make(OrganizationSwitcher, props)
        scene
          .expect(trigger(south.name))
          .toExist()
          .childEmit(Menu, menu, open)
          .expect(item(south.name))
          .toBeAbsent()
          .expect(item(north.name))
          .toExist()
          .childEmit(Menu, menu, pick(`organization:${north.id}`))
          .expectExact(HtmlCommand.Focus)
          .expect(trigger(south.name))
          .toHaveAttribute("aria-expanded", "false")
          .emitted(
            OrganizationSwitcherEvent.NavigateToOrganization({
              slug: north.slug
            })
          )
          .resolve(HtmlCommand.Focus, { found: true })
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("emits null to open the account from an organization without clearing the session", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const props = { snapshot, routeSlug: north.slug }
        const scene = yield* HtmlScene.make(OrganizationSwitcher, props)
        scene
          .childEmit(Menu, menu, open)
          .expect(item("Personal"))
          .toExist()
          .childEmit(Menu, menu, pick("personal"))
          .expectExact(HtmlCommand.Focus)
          .expect(trigger(north.name))
          .toHaveAttribute("aria-expanded", "false")
          .emitted(
            OrganizationSwitcherEvent.NavigateToOrganization({ slug: null })
          )
          .resolve(HtmlCommand.Focus, { found: true })
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("shows Personal for an explicit null route instead of the session organization", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const props = { snapshot, routeSlug: null }
        const scene = yield* HtmlScene.make(OrganizationSwitcher, props)
        scene
          .expect(trigger("Personal"))
          .toExist()
          .childEmit(Menu, menu, open)
          .expect(item("Personal"))
          .toBeAbsent()
          .expect(item("Settings"))
          .toHaveAttribute("href", "/settings/account")
          .expect(item("Manage"))
          .toBeAbsent()
          .expect(item(north.name))
          .toExist()
          .childEmit(Menu, menu, pick(`organization:${north.id}`))
          .expectExact(HtmlCommand.Focus)
          .emitted(
            OrganizationSwitcherEvent.NavigateToOrganization({
              slug: north.slug
            })
          )
          .resolve(HtmlCommand.Focus, { found: true })
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))

it("continues to change the session after server confirmation when routeSlug is omitted", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(OrganizationSwitcher, { snapshot })
        const next = { ...snapshot, activeOrganizationId: south.id }
        scene
          .expect(trigger(north.name))
          .toExist()
          .childEmit(Menu, menu, open)
          .expect(item("Personal"))
          .toBeAbsent()
          .childEmit(Menu, menu, pick(`organization:${south.id}`))
          .expectExact(SetActiveOrganization.make({ organizationId: south.id }))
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
          .expect(trigger(north.name))
          .toHaveAttribute("aria-expanded", "false")
          .resolve(HtmlCommand.Focus, { found: true })
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
