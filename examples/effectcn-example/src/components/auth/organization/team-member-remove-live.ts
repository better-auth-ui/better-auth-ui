import { Effect, Option, Redacted, Schema } from "effect"
import { validTeamScopeId } from "./team-create-commands"
import {
  matchesTeamMemberRemoval,
  RemoveTeamMember,
  TeamMemberRemoveReceipt,
  TeamMemberRemoveResult
} from "./team-member-remove-commands"

const exact = { onExcessProperty: "error" } as const
const decodeReceipt = Schema.decodeUnknownOption(TeamMemberRemoveReceipt, exact)
const decodeError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.String }),
  exact
)

export const teamMemberRemoveLiveLayer = () =>
  RemoveTeamMember.toLayer(({ organizationId, teamId, teamMemberId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (
          ![organizationId, teamId, teamMemberId].every((id) =>
            validTeamScopeId(id)
          )
        )
          return TeamMemberRemoveResult.Denied()
        const response = await fetch(
          `/api/auth/organization-settings/team-member-remove/${encodeURIComponent(organizationId)}/${encodeURIComponent(teamId)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ teamMemberId }),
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
            matchesTeamMemberRemoval(receipt.value, {
              organizationId,
              teamId,
              teamMemberId
            })
            ? TeamMemberRemoveResult.Removed({
                receipt: Redacted.make(receipt.value)
              })
            : TeamMemberRemoveResult.Unconfirmed()
        }
        const error = decodeError(payload)
        if (Option.isSome(error)) {
          const { code } = error.value
          if (
            (response.status === 401 && code === "UNAUTHENTICATED") ||
            (response.status === 403 && code === "FORBIDDEN") ||
            (response.status === 404 && code === "NOT_FOUND")
          )
            return TeamMemberRemoveResult.Denied()
        }
        return TeamMemberRemoveResult.Unconfirmed()
      },
      // A failed response is not evidence that the provider did not commit.
      catch: () => TeamMemberRemoveResult.Unconfirmed()
    }).pipe(Effect.catch(Effect.succeed))
  )
