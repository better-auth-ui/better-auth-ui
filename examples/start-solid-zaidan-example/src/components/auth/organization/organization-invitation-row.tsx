import type { JSX } from "solid-js"
import { formatAdditionalFieldValue } from "@better-auth-ui/core"
import type { OrganizationAuthClient } from "@better-auth-ui/core/plugins/organization"
import { useAuth, useAuthPlugin } from "@better-auth-ui/solid"
import {
  useCancelInvitation,
  useHasPermission,
  useInviteMember
} from "@better-auth-ui/solid/plugins/organization"
import { Send, X } from "lucide-solid"
import { For, Show } from "solid-js"
import { toast } from "solid-sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { TableCell, TableRow } from "@/components/ui/table"
import { organizationPlugin } from "@better-auth-ui/core/plugins/organization"
import {
  type OrganizationSelectableRow,
  OrganizationTableSelectRow
} from "./organization-table-selection"

type OrganizationInvitation = {
  createdAt?: Date | string | null
  email?: string | null
  id: string
  organizationId: string
  role?: string | null
  status?: string | null
  [key: string]: unknown
}

type RoleMap = Record<string, string>

const statusBadgeClasses: Record<string, string> = {
  accepted: "z-badge-status-accepted",
  canceled: "z-badge-status-canceled",
  pending: "z-badge-status-pending",
  rejected: "z-badge-status-rejected"
}

export type OrganizationInvitationRowProps = {
  columnIds: readonly string[]
  invitation: OrganizationInvitation
  roles: RoleMap
  selectableRow?: OrganizationSelectableRow
}

function formatRole(role?: string | null) {
  if (!role) return "Member"

  return role.charAt(0).toUpperCase() + role.slice(1)
}

function formatStatus(status?: string | null) {
  if (!status) return "Pending"

  return status.charAt(0).toUpperCase() + status.slice(1)
}

function formatInvitationDate(createdAt?: Date | string | null) {
  if (!createdAt) return "—"

  const date = createdAt instanceof Date ? createdAt : new Date(createdAt)

  if (Number.isNaN(date.getTime())) return "—"

  return date.toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "short"
  })
}

export function OrganizationInvitationRow(
  props: OrganizationInvitationRowProps
) {
  const auth = useAuth<OrganizationAuthClient>()
  const config = useAuthPlugin(organizationPlugin)
  const permission = useHasPermission(auth.authClient, () => ({
    permissions: { invitation: ["cancel"] }
  }))
  const invitePermission = useHasPermission(auth.authClient, () => ({
    permissions: { invitation: ["create"] }
  }))
  const cancelInvitation = useCancelInvitation(auth.authClient)

  // Better Auth treats a re-invite as a resend: it extends the existing
  // invitation's expiry and sends the email again rather than creating a
  // second row.
  const resendInvitation = useInviteMember(auth.authClient, () => ({
    onSuccess: () => toast.success(config.localization.invitationResent)
  }))
  const isPending = () => props.invitation.status === "pending"
  const roleLabel = () =>
    props.roles[props.invitation.role ?? ""] ??
    formatRole(props.invitation.role)
  const statusBadgeClass = () =>
    statusBadgeClasses[props.invitation.status ?? "pending"] ??
    statusBadgeClasses["pending"]

  const cells: Record<string, () => JSX.Element> = {
    select: () => (
      <Show when={props.selectableRow}>
        {(row) => (
          <TableCell>
            <OrganizationTableSelectRow
              localization={config.localization}
              row={row()}
            />
          </TableCell>
        )}
      </Show>
    ),
    email: () => (
      <TableCell>
        <div class="flex flex-col gap-1">
          <span class="font-medium">
            {props.invitation.email ?? "Invitation"}
          </span>
          <For each={config.modelFields.invitation}>
            {(field) => {
              const value = () =>
                formatAdditionalFieldValue(props.invitation[field.name])
              return (
                <Show when={value()}>
                  {(resolved) => (
                    <span class="text-muted-foreground text-xs">
                      {field.label}: {resolved()}
                    </span>
                  )}
                </Show>
              )
            }}
          </For>
        </div>
      </TableCell>
    ),
    createdAt: () => (
      <TableCell class="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
        {formatInvitationDate(props.invitation.createdAt)}
      </TableCell>
    ),
    role: () => <TableCell class="text-sm">{roleLabel()}</TableCell>,
    status: () => (
      <TableCell>
        <Badge class={statusBadgeClass()} variant="secondary">
          {formatStatus(props.invitation.status)}
        </Badge>
      </TableCell>
    ),
    actions: () => (
      <TableCell class="text-end">
        <div class="flex justify-end gap-2">
          <Show when={invitePermission.data?.success && isPending()}>
            <Button
              aria-label={config.localization.resendInvitation}
              disabled={resendInvitation.isPending}
              onClick={() => {
                resendInvitation.mutate({
                  ...Object.fromEntries(
                    config.modelFields.invitation.flatMap((field) => {
                      const value = props.invitation[field.name]
                      return value === undefined ? [] : [[field.name, value]]
                    })
                  ),
                  email: props.invitation.email ?? "",
                  organizationId: props.invitation.organizationId,
                  resend: true,
                  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the server can define custom organization roles; the client type lists only the configured defaults
                  role: (props.invitation.role ?? "member") as Parameters<
                    typeof resendInvitation.mutate
                  >[0]["role"]
                })
              }}
              size="icon-sm"
              type="button"
              variant="outline"
            >
              <Show
                when={resendInvitation.isPending}
                fallback={<Send class="size-4" />}
              >
                <Spinner />
              </Show>
            </Button>
          </Show>

          <Show when={permission.data?.success && isPending()}>
            <Button
              aria-label={config.localization.cancelInvitation}
              disabled={cancelInvitation.isPending}
              onClick={() => {
                cancelInvitation.mutate({
                  invitationId: props.invitation.id
                })
              }}
              size="icon-sm"
              type="button"
              variant="outline"
            >
              <Show
                when={cancelInvitation.isPending}
                fallback={<X class="size-4 text-destructive" />}
              >
                <Spinner class="text-destructive" />
              </Show>
            </Button>
          </Show>
        </div>
      </TableCell>
    )
  }

  return (
    <TableRow
      data-state={props.selectableRow?.getIsSelected() ? "selected" : undefined}
    >
      <For each={props.columnIds}>{(id) => cells[id]?.()}</For>
    </TableRow>
  )
}
