import { Clock, Effect, Layer, Redacted } from "effect"
import {
  CancellationCapabilityResult,
  CancellationResult,
  invitationCancellationLayer
} from "../../components/auth/organization/cancel-invitation-commands"
import {
  MemberRemovalRead,
  MemberRemovalResult,
  memberRemovalCommandsLayer
} from "../../components/auth/organization/member-removal-commands"
import {
  MemberRoleRead,
  MemberRoleUpdate,
  memberRoleCommandsLayer,
  type MemberRole
} from "../../components/auth/organization/member-role-commands"
import {
  InvitationResult,
  PeopleResult,
  organizationPeopleCommandsLayer,
  type OrganizationInvitation
} from "../../components/auth/organization/people-commands"

import {
  organizationLifecycleCommandsLayer,
  LifecycleActionResult,
  LifecycleCapabilityResult
} from "../../components/auth/organization/lifecycle-commands"
import {
  invitationResendLayer,
  ResendResult
} from "../../components/auth/organization/resend-invitation-commands"

const renewalWindow = 48 * 3_600_000
const assignableRoles = ["owner", "admin", "member"] as const

const demoInvitation = (
  id: string,
  local: string,
  role: MemberRole,
  status: string
): OrganizationInvitation => ({
  id,
  email: `${local}@example.test`,
  role,
  status,
  createdAt: "2026-03-12T10:00:00Z"
})

export function makePeopleStoryLayer(story?: "roster") {
  const id = "preview-acme"
  const members: {
    id: string
    name: string
    email: string
    role: MemberRole
  }[] =
    story === "roster"
      ? [
          {
            id: "owner",
            name: "Demo Owner",
            email: "owner@example.test",
            role: "owner"
          },
          {
            id: "admin",
            name: "Jane Doe",
            email: "jane.doe@example.test",
            role: "admin"
          },
          {
            id: "member",
            name: "John Smith",
            email: "john.smith@example.test",
            role: "member"
          }
        ]
      : [
          {
            id: "owner",
            name: "Alex Morgan",
            email: "alex@example.test",
            role: "owner"
          },
          {
            id: "member",
            name: "Sam Rivera",
            email: "sam@example.test",
            role: "member"
          }
        ]
  const invitations: OrganizationInvitation[] =
    story === "roster"
      ? [
          demoInvitation("jane", "jane.doe", "admin", "accepted"),
          demoInvitation("alex", "alex", "member", "pending"),
          demoInvitation("morgan", "morgan", "admin", "rejected"),
          demoInvitation("john", "john.smith", "member", "accepted"),
          demoInvitation("taylor", "taylor", "member", "canceled")
        ]
      : [
          {
            id: "first",
            email: "taylor@example.test",
            role: "member",
            status: "pending",
            createdAt: "2026-03-12T10:00:00Z"
          }
        ]
  const viewerIsOwner = () =>
    members.some((member) => member.id === "owner" && member.role === "owner")
  const viewer = () => members.find((member) => member.id === "owner")
  const onlyOwner = (role: MemberRole) =>
    role === "owner" &&
    members.filter((member) => member.role === "owner").length === 1
  const canLeave = () => {
    const member = viewer()
    return member !== undefined && !onlyOwner(member.role)
  }
  const expiration = new Map<string, number>()
  const canRenew = (invitation: OrganizationInvitation, now: number) =>
    viewerIsOwner() &&
    invitation.status === "pending" &&
    (expiration.get(invitation.id) ?? 0) > now &&
    !members.some((member) => member.email === invitation.email)
  const people = organizationPeopleCommandsLayer({
    read: ({ organizationId }) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        if (story === "roster" && !expiration.has("alex"))
          expiration.set("alex", now + renewalWindow)
        return organizationId === id && viewer()
          ? PeopleResult.Loaded({
              snapshot: Redacted.make({
                organizationId,
                members: members.map((member) => ({ ...member })),
                ...(story === "roster" && {
                  assignableRoles,
                  viewerMembership: { id: "owner", canLeave: canLeave() }
                }),
                invitations: invitations.map((invitation) =>
                  story === "roster"
                    ? { ...invitation, canResend: canRenew(invitation, now) }
                    : invitation
                ),
                canInvite: viewerIsOwner()
              })
            })
          : PeopleResult.NotFound()
      }),
    invite: ({ organizationId, email, selectedRole, selectedRoles }) =>
      Effect.gen(function* () {
        if (organizationId !== id) return InvitationResult.NotFound()
        if (!viewerIsOwner()) return InvitationResult.Forbidden()
        const address = Redacted.value(email).trim().toLowerCase()
        if (
          story === "roster" &&
          (selectedRoles || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(address))
        )
          return InvitationResult.InvalidInput()
        if (
          [
            ...members,
            ...invitations.filter(
              (entry) => story !== "roster" || entry.status === "pending"
            )
          ].some((entry) => entry.email === address)
        )
          return InvitationResult.Conflict()
        const now = yield* Clock.currentTimeMillis
        const invitation = {
          id: `preview-${invitations.length}`,
          email: address,
          role: selectedRoles?.join(",") ?? selectedRole ?? "member",
          status: "pending",
          createdAt: new Date(now).toISOString(),
          ...(story === "roster" && { canResend: true })
        }
        expiration.set(invitation.id, now + renewalWindow)
        invitations.push(invitation)
        return InvitationResult.Created({
          receipt: Redacted.make({ organizationId, invitation })
        })
      })
  })
  const services = Layer.merge(
    people,
    organizationLifecycleCommandsLayer({
      read: ({ organizationId }) =>
        Effect.sync(() =>
          organizationId === id && viewer()
            ? LifecycleCapabilityResult.Loaded({
                capability: { organizationId, canDelete: viewerIsOwner() }
              })
            : LifecycleCapabilityResult.Unavailable()
        ),
      runAction: (receipt) =>
        Effect.sync(() => {
          const member = viewer()
          if (receipt.organizationId !== id || !member)
            return LifecycleActionResult.Unavailable()
          if (receipt.action === "delete") {
            if (!viewerIsOwner()) return LifecycleActionResult.Unavailable()
            members.length = 0
            invitations.length = 0
            expiration.clear()
          } else {
            if (!canLeave()) return LifecycleActionResult.Unavailable()
            members.splice(members.indexOf(member), 1)
          }
          return LifecycleActionResult.Confirmed({ receipt })
        })
    })
  )
  if (story !== "roster") return services

  const memberFor = (scope: { organizationId: string; memberId: string }) =>
    members.find(
      (member) =>
        viewerIsOwner() &&
        scope.organizationId === id &&
        member.id === scope.memberId
    )
  return Layer.mergeAll(
    services,
    invitationResendLayer({
      resend: (scope) =>
        Effect.gen(function* () {
          const invitation = invitations.find(
            (row) => row.id === scope.invitationId
          )
          if (scope.organizationId !== id || !invitation)
            return ResendResult.NotFound()
          if (!viewerIsOwner()) return ResendResult.Forbidden()
          const now = yield* Clock.currentTimeMillis
          if (!canRenew(invitation, now)) return ResendResult.NoLongerPending()
          expiration.set(invitation.id, now + renewalWindow)
          return ResendResult.Confirmed({
            receipt: { ...scope, action: "resend", delivery: "not-confirmed" }
          })
        })
    }),
    memberRoleCommandsLayer({
      read: (scope) =>
        Effect.sync(() => {
          const member = memberFor(scope)
          return member
            ? MemberRoleRead.Loaded({
                capability: {
                  ...scope,
                  roles: [member.role],
                  assignableRoles,
                  allowMultipleRoles: false,
                  ownerRequired: onlyOwner(member.role)
                }
              })
            : MemberRoleRead.Denied()
        }),
      update: (input) =>
        Effect.sync(() => {
          const member = memberFor(input)
          if (!member) return MemberRoleUpdate.Denied()
          const [role] = input.roles
          if (!role || input.roles.length !== 1)
            return MemberRoleUpdate.InvalidInput()
          if (onlyOwner(member.role) && role !== "owner")
            return MemberRoleUpdate.LastOwner()
          member.role = role
          return MemberRoleUpdate.Confirmed({ receipt: input })
        })
    }),
    memberRemovalCommandsLayer({
      read: (scope) =>
        Effect.sync(() => {
          const member = memberFor(scope)
          return member
            ? MemberRemovalRead.Loaded({
                capability: {
                  ...scope,
                  canRemove: member.id !== "owner" && !onlyOwner(member.role)
                }
              })
            : MemberRemovalRead.Denied()
        }),
      remove: (scope) =>
        Effect.sync(() => {
          const member = memberFor(scope)
          if (!member || member.id === "owner" || onlyOwner(member.role))
            return MemberRemovalResult.Denied()
          members.splice(members.indexOf(member), 1)
          return MemberRemovalResult.Confirmed({
            receipt: { ...scope, action: "remove" }
          })
        })
    }),
    invitationCancellationLayer({
      read: ({ organizationId }) =>
        Effect.succeed(
          CancellationCapabilityResult.Loaded({
            capability: {
              organizationId,
              canCancel: organizationId === id && viewerIsOwner()
            }
          })
        ),
      cancel: (scope) =>
        Effect.sync(() => {
          const index = invitations.findIndex(
            (invitation) => invitation.id === scope.invitationId
          )
          const invitation = invitations[index]
          if (scope.organizationId !== id || !invitation)
            return CancellationResult.NotFound()
          if (!viewerIsOwner()) return CancellationResult.Forbidden()
          if (invitation.status !== "pending")
            return CancellationResult.NoLongerPending()
          invitations[index] = { ...invitation, status: "canceled" }
          return CancellationResult.Confirmed({
            receipt: { ...scope, action: "cancel" }
          })
        })
    })
  )
}
