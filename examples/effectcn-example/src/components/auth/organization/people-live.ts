import { invitationResendLive } from "./resend-invitation-live"
import {
  Array,
  Effect,
  Layer,
  Option,
  Predicate,
  Redacted,
  Schema
} from "effect"
import {
  CreateOrganizationInvitationArgsSchema,
  InvitationReceiptSchema,
  InvitationResult,
  OrganizationMemberPageRequestSchema,
  OrganizationPeopleSnapshotSchema,
  PeopleResult,
  organizationPeopleCommandsLayer,
  type OrganizationInvitationRole,
  type OrganizationMemberPageRequest,
  type OrganizationPeopleSnapshot
} from "./people-commands"

const endpoint = "/api/auth/organization-settings/people"

type InvitationPost = {
  readonly email: string
} & (
  | {
      readonly selectedRole?: OrganizationInvitationRole
      readonly selectedRoles?: never
    }
  | {
      readonly selectedRole?: never
      readonly selectedRoles: readonly OrganizationInvitationRole[]
    }
)

const request = ({
  organizationId,
  signal,
  memberPage,
  invitation
}: {
  readonly organizationId: string
  readonly signal: AbortSignal
} & (
  | {
      readonly memberPage?: OrganizationMemberPageRequest
      readonly invitation?: never
    }
  | {
      readonly memberPage?: never
      readonly invitation: InvitationPost
    }
)) =>
  fetch(
    `${endpoint}/${encodeURIComponent(organizationId)}${memberPage === undefined ? "" : serializeMemberPage(memberPage)}`,
    {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal,
      ...(invitation === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(invitation)
          })
    }
  )

const validOrganizationId = /^[\w-]{1,128}$/u

const serializeMemberPage = ({
  limit,
  offset,
  role,
  sortDirection
}: OrganizationMemberPageRequest) => {
  const query = new URLSearchParams({
    limit: String(limit),
    offset: String(offset)
  })
  if (role !== undefined) query.set("role", role)
  if (sortDirection !== undefined) query.set("sortDirection", sortDirection)
  return `?${query.toString()}`
}

const matchesMemberPageRequestSchema = Schema.is(
  OrganizationMemberPageRequestSchema
)

// Inspect the original request before schema projection or query serialization.
const isMemberPageRequest = (
  input: unknown
): input is OrganizationMemberPageRequest =>
  Predicate.isObject(input) &&
  Reflect.ownKeys(input).every((key) =>
    Object.hasOwn(OrganizationMemberPageRequestSchema.fields, key)
  ) &&
  matchesMemberPageRequestSchema(input)

// Ignore unrecognized capacity hints and keep pagination metadata opt-in.
const normalizeSnapshot = (input: unknown, paged: boolean) => {
  if (!Predicate.isObject(input)) return input
  const { capacity, memberPage, ...fields } = input
  const snapshot = paged ? { ...fields, memberPage } : fields
  if (!Predicate.isObject(capacity)) return snapshot
  const { membershipFull, invitationLimitReached } = capacity
  return {
    ...snapshot,
    capacity: {
      ...(typeof membershipFull === "boolean" && { membershipFull }),
      ...(typeof invitationLimitReached === "boolean" && {
        invitationLimitReached
      })
    }
  }
}

// The public projection omits row organization IDs; don't discard conflicting
// scope before checking it if the response supplies those IDs.
const hasCrossOrganizationMember = (input: unknown, organizationId: string) =>
  Predicate.isObject(input) &&
  globalThis.Array.isArray(input["members"]) &&
  input["members"].some(
    (member: unknown) =>
      Predicate.isObject(member) &&
      "organizationId" in member &&
      member["organizationId"] !== organizationId
  )

const matchesMemberPage = (
  { members, memberPage }: OrganizationPeopleSnapshot,
  { limit, offset, role }: OrganizationMemberPageRequest
) => {
  if (memberPage?.limit !== limit || memberPage.offset !== offset) return false

  // A shrinking total can legitimately leave the requested offset beyond the end.
  const expectedRows = Math.min(limit, Math.max(0, memberPage.total - offset))
  return (
    members.length === expectedRows &&
    new Set(Array.map(members, (member) => member.id)).size ===
      members.length &&
    (role === undefined || members.every((member) => member.role === role))
  )
}

const decodeInvitationArgs = Schema.decodeUnknownOption(
  CreateOrganizationInvitationArgsSchema
)

const peopleTransport = () =>
  organizationPeopleCommandsLayer({
    read: ({ organizationId, memberPage }) =>
      Effect.tryPromise({
        try: async (signal) => {
          if (!validOrganizationId.test(organizationId)) {
            return PeopleResult.NotFound()
          }
          if (memberPage !== undefined && !isMemberPageRequest(memberPage)) {
            return PeopleResult.Unavailable()
          }
          const response = await request({
            organizationId,
            signal,
            ...(memberPage === undefined ? {} : { memberPage })
          })
          if (response.status === 401) return PeopleResult.SignedOut()
          if (response.status === 403) return PeopleResult.Forbidden()
          if (response.status === 404) return PeopleResult.NotFound()
          if (response.status !== 200) return PeopleResult.Unavailable()

          const input: unknown = await response.json()
          if (
            memberPage !== undefined &&
            hasCrossOrganizationMember(input, organizationId)
          ) {
            return PeopleResult.Unavailable()
          }
          const maybeSnapshot = Schema.decodeUnknownOption(
            OrganizationPeopleSnapshotSchema
          )(normalizeSnapshot(input, memberPage !== undefined))
          if (
            Option.isNone(maybeSnapshot) ||
            maybeSnapshot.value.organizationId !== organizationId
          ) {
            return PeopleResult.Unavailable()
          }
          if (
            memberPage !== undefined &&
            !matchesMemberPage(maybeSnapshot.value, memberPage)
          ) {
            return PeopleResult.Unavailable()
          }
          return PeopleResult.Loaded({
            snapshot: Redacted.make(maybeSnapshot.value)
          })
        },
        catch: () => PeopleResult.Unavailable()
      }).pipe(Effect.catch(Effect.succeed)),
    invite: (args) =>
      Effect.tryPromise({
        try: async (signal) => {
          const { organizationId } = args
          if (!validOrganizationId.test(organizationId)) {
            return InvitationResult.NotFound()
          }
          const maybeArgs = decodeInvitationArgs(args)
          if (Option.isNone(maybeArgs)) return InvitationResult.InvalidInput()

          const { email, selectedRole, selectedRoles } = maybeArgs.value
          const address = Redacted.value(email)
          const invitation: InvitationPost =
            selectedRoles === undefined
              ? {
                  email: address,
                  ...(selectedRole === undefined ? {} : { selectedRole })
                }
              : { email: address, selectedRoles }
          const expectedRole =
            selectedRoles?.join(",") ?? selectedRole ?? "member"
          const response = await request({ organizationId, signal, invitation })
          if (response.status === 400) return InvitationResult.InvalidInput()
          if (response.status === 401) return InvitationResult.SignedOut()
          if (response.status === 403) return InvitationResult.Forbidden()
          if (response.status === 404) return InvitationResult.NotFound()
          if (response.status === 409) {
            const error: unknown = await response.json().catch(() => undefined)
            return Predicate.isObject(error) &&
              error["code"] === "INVITATION_LIMIT_REACHED"
              ? InvitationResult.InvitationLimitReached()
              : InvitationResult.Conflict()
          }
          if (response.status !== 200) return InvitationResult.Unavailable()

          const input: unknown = await response.json()
          const maybeReceipt = Schema.decodeUnknownOption(
            InvitationReceiptSchema
          )(input)
          return Option.isSome(maybeReceipt) &&
            maybeReceipt.value.organizationId === organizationId &&
            maybeReceipt.value.invitation.role === expectedRole
            ? InvitationResult.Created({
                receipt: Redacted.make(maybeReceipt.value)
              })
            : InvitationResult.Unavailable()
        },
        catch: () => InvitationResult.Unavailable()
      }).pipe(Effect.catch(Effect.succeed))
  })

export const organizationPeopleLayer = () =>
  Layer.merge(peopleTransport(), invitationResendLive())
