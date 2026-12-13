import { Schema } from "effect"
import { Html } from "effect/ui/html"
import {
  organizationBillingCodeField,
  organizationModelFieldsField
} from "./commands"
import { OrganizationProfileEvent } from "./profile-commands"
import {
  organizationLogoOptionsField,
  organizationProfileFieldProps,
  organizationProfileProps
} from "./profile-definition"
import { OrganizationProfileEditor } from "./profile-editor"

export const organizationProfileOptionsField = {
  organizationOptions: Schema.optionalKey(
    Schema.Struct({
      hideSlug: organizationProfileFieldProps.hideSlug,
      ...organizationLogoOptionsField,
      ...organizationModelFieldsField
    })
  )
}

const props = Schema.Struct({
  ...organizationProfileProps,
  ...organizationProfileFieldProps,
  ...organizationProfileOptionsField
})
export type OrganizationProfileProps = typeof props.Type

export const OrganizationProfile = Html.component({
  name: "OrganizationProfile",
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
    const { organizationOptions, hideSlug, ...profileProps } = h.props
    const { logo } = organizationOptions ?? {}
    const billingCodeField = organizationBillingCodeField(organizationOptions)
    return OrganizationProfileEditor(h, {
      key: profileProps.organizationId,
      props: {
        ...profileProps,
        hideSlug: hideSlug ?? organizationOptions?.hideSlug ?? false,
        logoEnabled: logo?.enabled ?? true,
        ...(logo === undefined ? {} : { logo }),
        ...(billingCodeField !== undefined && { billingCodeField }),
        mode: "profile"
      },
      onEmit: {
        ProfileChanged: ({ profile }) =>
          OrganizationProfileEvent.ProfileChanged({ profile })
      }
    })
  }
})
