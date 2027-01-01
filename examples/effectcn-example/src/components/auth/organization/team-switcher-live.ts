import { Effect, Option, Redacted, Schema } from "effect"
import {
  OrganizationUserTeams,
  ReadOrganizationUserTeams,
  UserTeamsResult
} from "./team-switcher-commands"

const endpoint = "/api/auth/organization-settings/user-teams"
const validOrganizationId = /^[\w-]{1,128}$/u
const decode = Schema.decodeUnknownOption(OrganizationUserTeams, {
  onExcessProperty: "error"
})

export const teamSwitcherLayer = () =>
  ReadOrganizationUserTeams.toLayer(({ organizationId }) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (!validOrganizationId.test(organizationId))
          return UserTeamsResult.NotFound()
        const response = await fetch(
          `${endpoint}/${encodeURIComponent(organizationId)}`,
          {
            method: "GET",
            cache: "no-store",
            redirect: "error",
            credentials: "same-origin",
            signal
          }
        )
        if (response.status === 401) return UserTeamsResult.SignedOut()
        if (response.status === 404) return UserTeamsResult.NotFound()
        if (!response.ok) return UserTeamsResult.Unavailable()
        const snapshot = decode(await response.json())
        if (
          Option.isNone(snapshot) ||
          snapshot.value.organizationId !== organizationId
        ) {
          return UserTeamsResult.Unavailable()
        }
        return UserTeamsResult.Loaded({
          snapshot: Redacted.make(snapshot.value)
        })
      },
      catch: () => UserTeamsResult.Unavailable()
    }).pipe(Effect.catch(Effect.succeed))
  )
