import { Effect, Layer, Option, Redacted, Schema } from "effect"
import { validTeamScopeId } from "./team-create-commands"
import {
  AddTeamMember,
  matchesCandidatePage,
  ReadTeamMemberCandidates,
  TeamMemberAddReceipt,
  TeamMemberAddResult,
  TeamMemberCandidatePage,
  TeamMemberCandidatesResult,
  teamCandidatePageSize
} from "./team-member-add-commands"

const exact = { onExcessProperty: "error" } as const
const decodePage = Schema.decodeUnknownOption(TeamMemberCandidatePage, exact)
const decodeReceipt = Schema.decodeUnknownOption(TeamMemberAddReceipt, exact)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)
const scopedPath = (
  operation: string,
  organizationId: string,
  teamId: string
) =>
  `/api/auth/organization-settings/${operation}/${encodeURIComponent(organizationId)}/${encodeURIComponent(teamId)}`

const candidateLayer = () =>
  ReadTeamMemberCandidates.toLayer(({ organizationId, teamId, after }) =>
    Effect.tryPromise({
      try: async (signal) => {
        const scope = { organizationId, teamId }
        if (
          !validTeamScopeId(organizationId) ||
          !validTeamScopeId(teamId) ||
          (after !== null && !validTeamScopeId(after))
        )
          return TeamMemberCandidatesResult.Denied()
        const query = new URLSearchParams({
          limit: String(teamCandidatePageSize)
        })
        if (after !== null) query.set("after", after)
        const response = await fetch(
          `${scopedPath("team-member-candidates", organizationId, teamId)}?${query}`,
          {
            method: "GET",
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        if ([401, 403, 404].includes(response.status))
          return TeamMemberCandidatesResult.Denied()
        if (response.status !== 200)
          return TeamMemberCandidatesResult.Unavailable()
        const page = decodePage(await response.json())
        return Option.isSome(page) &&
          matchesCandidatePage(page.value, scope, after)
          ? TeamMemberCandidatesResult.Loaded({
              page: Redacted.make(page.value)
            })
          : TeamMemberCandidatesResult.Unavailable()
      },
      catch: () => TeamMemberCandidatesResult.Unavailable()
    }).pipe(Effect.catch(Effect.succeed))
  )

const addLayer = () =>
  AddTeamMember.toLayer(({ organizationId, teamId, userId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (
          ![organizationId, teamId, userId].every((id) => validTeamScopeId(id))
        )
          return TeamMemberAddResult.Denied()
        const response = await fetch(
          scopedPath("team-member-add", organizationId, teamId),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId }),
            cache: "no-store",
            credentials: "same-origin",
            redirect: "error",
            signal
          }
        )
        const payload: unknown = await response.json()
        if (response.status === 200) {
          const receipt = decodeReceipt(payload)
          return Option.isSome(receipt) &&
            receipt.value.organizationId === organizationId &&
            receipt.value.teamId === teamId &&
            receipt.value.userId === userId &&
            validTeamScopeId(receipt.value.teamMemberId)
            ? TeamMemberAddResult.Added({
                receipt: Redacted.make(receipt.value)
              })
            : TeamMemberAddResult.Unconfirmed()
        }
        const error = decodeError(payload)
        if (Option.isNone(error)) return TeamMemberAddResult.Unconfirmed()
        const { code } = error.value
        if (
          (response.status === 401 && code === "UNAUTHENTICATED") ||
          (response.status === 403 && code === "FORBIDDEN") ||
          (response.status === 404 && code === "NOT_FOUND")
        )
          return TeamMemberAddResult.Denied()
        if (response.status === 409 && code === "TEAM_MEMBER_LIMIT_REACHED")
          return TeamMemberAddResult.LimitReached()
        if (
          (response.status === 503 && code === "UNAVAILABLE") ||
          (response.status === 400 && code === "INVALID_INPUT")
        )
          return TeamMemberAddResult.Unavailable()
        return TeamMemberAddResult.Unconfirmed()
      },
      // A POST can commit before the browser loses its response. Never resend it.
      catch: () => TeamMemberAddResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
  )

export const teamMemberAddLiveLayer = () =>
  Layer.merge(candidateLayer(), addLayer())
