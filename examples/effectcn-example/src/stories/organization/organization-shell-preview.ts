import { Array, Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { BrowserHost, Html } from "effect/ui/html"
import { makeTabs } from "effect/ui/kit"
import { OrganizationPeople } from "../../components/auth/organization/organization-people"
import { organizationIcon } from "../../components/auth/organization/presentation"
import {
  icon,
  navItemClass,
  navListClass
} from "../../components/auth/settings/security/presentation"
import {
  organizationPreviewId,
  OrganizationSettingsPreviewContent
} from "./organization-settings-preview"
import {
  configureOrganizationPreview,
  organizationPreviewGap
} from "./organization-preview-layout"
import { makePeopleStoryLayer } from "./people-story-layer"
import { renderProfileCanvas } from "./profile-canvas"

const Section = Schema.Literals(["settings", "people"])
const Message = UiSchema.TaggedEnum({ SelectedSection: { value: Section } })
const OrganizationTabs = makeTabs({ value: Section })
const sections = [
  { value: "settings", label: "Settings" },
  { value: "people", label: "People" }
] as const

const OrganizationShellPreview = Html.component({
  name: "OrganizationShellPreview",
  model: Section,
  message: Message,
  restore: false
}).make({
  init: () => "settings",
  update: { SelectedSection: ($, { value }) => $.set(value) },
  view: (h, active) =>
    OrganizationTabs(h, {
      props: { value: active, tabs: sections, keepMounted: true },
      onEmit: { Selected: ({ value }) => Message.SelectedSection({ value }) },
      view: (tabs) => {
        const settings = tabs.panel({ element: h.div, value: "settings" })
        const people = tabs.panel({ element: h.div, value: "people" })
        return tabs
          .root(h.div)
          .class("flex flex-col", organizationPreviewGap)
          .children(
            tabs
              .list(h.div.attr("aria-label", "Organization"))
              .class(navListClass)
              .children(
                Array.map(sections, ({ value, label }) =>
                  tabs
                    .tab({
                      element: h.button
                        .attr("type", "button")
                        .attr("data-section", value),
                      value
                    })
                    .class(navItemClass(value === active))
                    .children(
                      value === "settings"
                        ? organizationIcon(h, "settings")
                        : icon(h, "account"),
                      label
                    )
                )
              ),
            settings?.children(
              OrganizationSettingsPreviewContent(h, { props: {} })
            ),
            people?.children(
              OrganizationPeople(h, {
                props: { organizationId: organizationPreviewId }
              })
            )
          )
      }
    })
})

export const renderOrganizationShellPreview = () =>
  renderProfileCanvas(
    (host) =>
      BrowserHost.mountEffect(OrganizationShellPreview, {}, host, {
        head: false
      }).pipe(Effect.provide(makePeopleStoryLayer("roster"))),
    (canvas) => {
      canvas.firstElementChild?.classList.add(
        "has-[[data-section=people][aria-selected=true]]:max-w-none"
      )
      return configureOrganizationPreview(canvas)
    }
  )
