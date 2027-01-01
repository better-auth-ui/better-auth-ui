import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
  organizationKeyConfigurations,
  type OrganizationKeySettings
} from "./client"
import { makeOrganizationApiKeys } from "./organization-api-keys"

const Message = UiSchema.TaggedEnum({
  SelectedConfiguration: { id: Schema.String }
})
const Def = Html.component({
  name: "OrganizationApiKeySettings",
  props: Schema.Struct({}),
  model: Schema.Struct({ configId: Schema.String }),
  message: Message,
  restore: false
})
/** Mount once per organization/session/access revision. Selection remounts the scoped list. */
export function makeOrganizationApiKeySettings(
  settings: OrganizationKeySettings
) {
  const choices = organizationKeyConfigurations(settings.options)
  const initial = settings.configId ?? choices[0]?.id
  if (
    !settings.options ||
    !initial ||
    !choices.some((choice) => choice.id === initial)
  )
    return null
  const cards = new Map(
    choices.map((choice) => [
      choice.id,
      makeOrganizationApiKeys({ ...settings, configId: choice.id })
    ])
  )
  if (!cards.get(initial)) return null
  const labels = settings.options.localization
  return Def.make({
    init: ($) => $.set({ configId: initial }),
    update: Def.update({
      SelectedConfiguration: ($, { id }) =>
        cards.has(id) ? $.evolve({ configId: id }) : $.model
    }),
    view: Def.view((h, { configId }) => {
      const Card = cards.get(configId)
      return h.div.class("grid gap-3").children(
        choices.length > 1 &&
          h.div.class("grid gap-2").children(
            h.label
              .attr("for", h.id("configuration"))
              .children(labels.configuration),
            h.select
              .id(h.id("configuration"))
              .value(configId)
              .on("change", ({ value }) =>
                Message.SelectedConfiguration({ id: value })
              )
              .children(
                ...choices.map((choice) =>
                  h.option
                    .key(choice.id)
                    .attr("value", choice.id)
                    .children(choice.label)
                )
              )
          ),
        Card?.(h, { key: configId, props: {} })
      )
    })
  })
}
