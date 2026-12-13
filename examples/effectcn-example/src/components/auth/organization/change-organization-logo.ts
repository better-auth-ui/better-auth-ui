import { Schema } from "effect"
import { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { OrganizationProfileEvent } from "./profile-commands"
import {
  organizationLogoOptionsField,
  organizationProfileProps
} from "./profile-definition"
import { OrganizationProfileEditor } from "./profile-editor"

const props = Schema.Struct({
  ...organizationProfileProps,
  organizationOptions: Schema.optionalKey(
    Schema.Struct(organizationLogoOptionsField)
  )
})
export type ChangeOrganizationLogoProps = typeof props.Type

export const ChangeOrganizationLogo = Html.component({
  name: "ChangeOrganizationLogo",
  props,
  model: Schema.Null,
  message: OrganizationProfileEvent,
  events: OrganizationProfileEvent,
  restore: false
}).make({
  init: () => null,
  update: {
    ProfileChanged: ($, { profile }) =>
      $.emit(OrganizationProfileEvent.ProfileChanged({ profile }))
  },
  view: (h) => {
    const { organizationOptions, ...profileProps } = h.props
    const { logo } = organizationOptions ?? {}
    if (logo?.enabled === false) return View.text("")
    return OrganizationProfileEditor(h, {
      key: profileProps.organizationId,
      props: {
        ...profileProps,
        mode: "logo",
        ...(logo === undefined ? {} : { logo })
      },
      onEmit: {
        ProfileChanged: ({ profile }) =>
          OrganizationProfileEvent.ProfileChanged({ profile })
      }
    })
  }
})
