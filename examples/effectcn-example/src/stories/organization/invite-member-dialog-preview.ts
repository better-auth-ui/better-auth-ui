import { Redacted } from "effect"
import { BrowserHost } from "effect/ui/html"
import { InviteMemberDialog } from "../../components/auth/organization/invite-member-dialog"
import { renderPeopleCanvas } from "./people-canvas"

export const renderInviteMemberDialogPreview = () =>
  renderPeopleCanvas((root) =>
    BrowserHost.mountEffect(
      InviteMemberDialog,
      { organizationId: "preview-acme" },
      root
    )
  )

export const renderSingleRoleInviteMemberDialogPreview = () =>
  renderPeopleCanvas((root) =>
    BrowserHost.mountEffect(
      InviteMemberDialog,
      { organizationId: "preview-acme", assignableRoles: ["member", "admin"] },
      root
    )
  )

export const renderMultipleRoleInviteMemberDialogPreview = () =>
  renderPeopleCanvas((root) => {
    const host = document.createElement("div")
    const confirmation = document.createElement("output")
    confirmation.className = "text-sm text-muted-foreground"
    root.classList.add("grid", "gap-2")
    root.append(host, confirmation)

    return BrowserHost.mountEffect(
      InviteMemberDialog,
      {
        organizationId: "preview-acme",
        allowMultipleRoles: true,
        assignableRoles: ["member", "admin", "owner"]
      },
      host,
      {
        onEmit: ({ receipt }) => {
          const { role } = Redacted.value(receipt).invitation
          confirmation.textContent = `Preview confirmed roles: ${role.replaceAll(",", ", ")}`
        }
      }
    )
  })
