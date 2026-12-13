import { Effect, Layer } from "effect"
import { mountOrganizationsSettings } from "../../components/auth/organization/organization-plugin"
import { defaultOrganizationSlugPrefix } from "../../organization-route-config"
import {
  configureOrganizationPreview,
  organizationPreviewGap
} from "./organization-preview-layout"
import { membershipPreviewSnapshot } from "./organization-story-layer"
import { renderPreviewCanvas } from "./preview-canvas"
import { makeRecipientStoryLayer } from "./recipient-story-layer"

export const renderOrganizationsSettingsPreview = () =>
  renderPreviewCanvas(
    membershipPreviewSnapshot,
    (host) => {
      const list = document.createElement("div")
      const inbox = document.createElement("div")
      host.className = `flex w-full min-w-0 flex-col ${organizationPreviewGap}`
      host.append(list, inbox)
      return Layer.build(
        mountOrganizationsSettings(
          { list, inbox },
          { slug: null, slugPrefix: defaultOrganizationSlugPrefix }
        )
      ).pipe(
        Effect.provide(
          makeRecipientStoryLayer({
            id: "inv_initech",
            organizationName: "Initech",
            role: "member",
            createdAt: "2026-03-12T10:00:00.000Z"
          })
        )
      )
    },
    configureOrganizationPreview
  )
