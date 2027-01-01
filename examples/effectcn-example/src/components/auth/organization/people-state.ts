import { Array, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { evolve } from "effect/ui/UiStruct"
import {
  InvitationReceiptData,
  OrganizationMemberPageRequestSchema,
  type OrganizationMemberPageRequest,
  PeopleResult,
  PeopleSnapshot,
  ReadOrganizationPeople
} from "./people-commands"

export const peopleProps = {
  organizationId: Schema.String,
  className: Schema.optionalKey(Schema.String)
}

export const memberPagingProps = {
  pageSize: Schema.optionalKey(OrganizationMemberPageRequestSchema.fields.limit)
}

export const memberPageSizes = (configuredSize: number) =>
  [...new Set([10, 20, 50, configuredSize])].sort((left, right) => left - right)

export const lastMemberOffset = ({
  limit,
  total
}: {
  readonly limit: number
  readonly total: number
}) => Math.floor(Math.max(0, total - 1) / limit) * limit

export const memberRosterKey = ({
  organizationId,
  pageSize
}: { readonly organizationId: string } & {
  readonly pageSize?: number
}) =>
  pageSize === undefined
    ? organizationId
    : JSON.stringify([organizationId, pageSize])

export const PeopleState = UiSchema.TaggedEnum({
  Loading: {},
  Ready: { snapshot: PeopleSnapshot },
  Failed: { message: Schema.String }
})

export const peopleMessages = {
  RetriedRead: {},
  SettledRead: { result: PeopleResult },
  CreatedInvitation: { receipt: InvitationReceiptData }
}

export const PeopleMessage = UiSchema.TaggedEnum(peopleMessages)

export const MemberPagePhase = UiSchema.TaggedEnum({
  Pending: {},
  Settled: {},
  Failed: { message: Schema.String }
})

export const MemberPaging = Schema.Struct({
  request: OrganizationMemberPageRequestSchema,
  revision: Schema.Int,
  phase: MemberPagePhase
})

export const nextMemberRead = (
  request: OrganizationMemberPageRequest,
  previousRevision: number
): typeof MemberPaging.Type => ({
  request,
  revision: previousRevision + 1,
  phase: MemberPagePhase.Pending()
})

export const memberReadMessages = {
  SettledMemberRead: { revision: Schema.Int, result: PeopleResult }
}
const MemberReadMessage = UiSchema.TaggedEnum(memberReadMessages)

export const readMemberPage = (
  organizationId: string,
  { request, revision }: typeof MemberPaging.Type
) =>
  ReadOrganizationPeople.make({ organizationId, memberPage: request }).pipe(
    Command.map((result) =>
      MemberReadMessage.SettledMemberRead({ revision, result })
    )
  )

export const readPeople = (organizationId: string) =>
  ReadOrganizationPeople.make({ organizationId }).pipe(
    Command.map((result) => PeopleMessage.SettledRead({ result }))
  )

const failedRead = () =>
  PeopleState.Failed({ message: "Could not load organization people." })

export const peopleStateFrom = (
  result: typeof PeopleResult.Type,
  organizationId: string
) =>
  PeopleResult.match(result, {
    Loaded: ({ snapshot }) =>
      Redacted.value(snapshot).organizationId === organizationId
        ? PeopleState.Ready({ snapshot })
        : failedRead(),
    SignedOut: () =>
      PeopleState.Failed({
        message: "Sign in again to view organization people."
      }),
    Forbidden: () =>
      PeopleState.Failed({
        message: "You do not have permission to view organization people."
      }),
    NotFound: () =>
      PeopleState.Failed({
        message: "This organization is no longer available."
      }),
    Unavailable: failedRead
  })

export const retainMemberWindow = (
  previous: typeof PeopleState.Type,
  latest: typeof PeopleState.cases.Ready.Type
) => {
  if (!PeopleState.is("Ready")(previous)) return latest
  const { members, memberPage } = Redacted.value(previous.snapshot)
  if (memberPage === undefined) return latest
  return PeopleState.Ready({
    snapshot: Redacted.make(
      evolve(Redacted.value(latest.snapshot), {
        members: () => members,
        memberPage: () => memberPage
      })
    )
  })
}

export const recordInvitation = (
  state: typeof PeopleState.Type,
  receipt: typeof InvitationReceiptData.Type
) => {
  if (!PeopleState.is("Ready")(state)) {
    return state
  }
  const snapshot = Redacted.value(state.snapshot)
  const { organizationId, invitation } = Redacted.value(receipt)
  if (snapshot.organizationId !== organizationId) {
    return state
  }
  const nextInvitations = [
    invitation,
    ...Array.filter(snapshot.invitations, ({ id }) => id !== invitation.id)
  ]
  return PeopleState.Ready({
    snapshot: Redacted.make(
      evolve(snapshot, { invitations: () => nextInvitations })
    )
  })
}
