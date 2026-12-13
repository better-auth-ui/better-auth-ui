import { Effect, Redacted } from "effect"
import { BrowserHost } from "effect/ui/html"
import { TeamSwitcher } from "../../components/auth/organization/team-switcher"
import {
  ReadOrganizationUserTeams,
  UserTeamsResult
} from "../../components/auth/organization/team-switcher-commands"
import { renderPreviewCanvas } from "./preview-canvas"

const organizationId = "team-switcher-preview"
const sampleTeams = [
  { id: "design", name: "Design studio" },
  { id: "research", name: "Research group" }
]

export function renderTeamSwitcherPreview(empty = false) {
  const teams = empty ? [] : sampleTeams
  const command = ReadOrganizationUserTeams.toLayer(
    ({ organizationId: requested }) =>
      Effect.succeed(
        requested === organizationId
          ? UserTeamsResult.Loaded({
              snapshot: Redacted.make({ organizationId, teams })
            })
          : UserTeamsResult.NotFound()
      )
  )
  return renderPreviewCanvas(false, (root) =>
    Effect.gen(function* () {
      root.className = "flex min-w-0 flex-col items-start gap-4"
      const status = document.createElement("output")
      status.className = "text-sm text-muted-foreground"
      status.textContent = "Application filter: all teams"
      const mounted = yield* BrowserHost.mountEffect(
        TeamSwitcher,
        { organizationId, teamId: null },
        root,
        {
          onEmit: (event) => {
            if (event.organizationId !== organizationId) return
            mounted.setProps({ organizationId, teamId: event.teamId })
            const team = teams.find(({ id }) => id === event.teamId)
            status.textContent = `Application filter: ${team?.name ?? "all teams"}`
          }
        }
      )
      root.append(status)
    }).pipe(Effect.provide(command))
  )
}
