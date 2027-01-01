import { Effect, Redacted, Schema } from "effect"
import { BrowserHost, Html } from "effect/ui/html"
import {
  LifecycleActionResult,
  LifecycleCapabilityResult,
  organizationLifecycleCommandsLayer
} from "../../components/auth/organization/lifecycle-commands"
import { OrganizationDangerZone } from "../../components/auth/organization/organization-danger-zone"
import { OrganizationProfile } from "../../components/auth/organization/organization-profile"
import {
  OrganizationProfileEvent,
  OrganizationProfileSchema
} from "../../components/auth/organization/profile-commands"
import {
  configureOrganizationPreview,
  organizationPreviewGap
} from "./organization-preview-layout"
import { renderProfileCanvas } from "./profile-canvas"

export const organizationPreviewId = "preview-acme"

export const organizationPreviewLifecycleLayer =
  organizationLifecycleCommandsLayer({
    read: ({ organizationId }) =>
      Effect.succeed(
        organizationId === organizationPreviewId
          ? LifecycleCapabilityResult.Loaded({
              capability: { organizationId, canDelete: true }
            })
          : LifecycleCapabilityResult.Unavailable()
      ),
    runAction: (receipt) =>
      Effect.succeed(
        receipt.organizationId === organizationPreviewId
          ? LifecycleActionResult.Confirmed({ receipt })
          : LifecycleActionResult.Unavailable()
      )
  })

export const OrganizationSettingsPreviewContent = Html.component({
  name: "OrganizationSettingsPreviewContent",
  model: Schema.Struct({
    name: OrganizationProfileSchema.fields.name,
    slug: OrganizationProfileSchema.fields.slug,
    logo: OrganizationProfileSchema.fields.logo
  }),
  message: OrganizationProfileEvent,
  restore: false
}).make({
  init: () => ({ name: "Acme Labs", slug: "acme", logo: null }),
  update: {
    ProfileChanged: ($, { profile }) => {
      const { id, name, slug, logo } = Redacted.value(profile)
      return id === organizationPreviewId ? $.set({ name, slug, logo }) : $
    }
  },
  view: (h, { name, slug, logo }) =>
    h.div.class("flex min-w-0 flex-col", organizationPreviewGap).children(
      OrganizationProfile(h, {
        props: { organizationId: organizationPreviewId },
        onEmit: { ProfileChanged: OrganizationProfileEvent.ProfileChanged }
      }),
      OrganizationDangerZone(h, {
        props: {
          organizationId: organizationPreviewId,
          className:
            "group-data-[organization-layout=host]/organization-preview:[&_[data-slot=card-content]>div:has(>button[aria-haspopup=dialog])>div>p]:leading-[1.75]",
          name,
          slug,
          ...(logo === null ? {} : { logo })
        }
      })
    )
})

export const renderOrganizationSettingsPreview = () =>
  renderProfileCanvas(
    (host) =>
      BrowserHost.mountEffect(OrganizationSettingsPreviewContent, {}, host, {
        head: false
      }).pipe(Effect.provide(organizationPreviewLifecycleLayer)),
    configureOrganizationPreview
  )
