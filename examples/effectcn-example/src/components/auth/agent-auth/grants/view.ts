import type { Localization } from "@better-auth-ui/core"
import type { AgentAuthLocalization } from "@better-auth-ui/core/plugins/agent-auth"
import { Array, Option } from "effect"
import { button } from "#ui/button"
import { card, cardContent } from "../../../ui/card"
import {
  type Agent,
  Def,
  Message,
  Phase,
  cancelRef,
  confirmRef
} from "./definition"

const paths = {
  bot: "M12 8V4H9 M5 8h14v12H5z M2 12v4m20-4v4 M9 12v2m6-2v2",
  shield: "m12 2 9 4v6c0 5-5 8-9 10-4-2-9-5-9-10V6z M12 8v5m0 3v.1",
  close: "M18 6 6 18 M6 6l12 12"
}
const icon = Def.fragment((h, name: keyof typeof paths, size: string) =>
  h.svg
    .class(size)
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .children(h.path.attr("d", paths[name]))
)

const badge = Def.fragment((h, label: string) =>
  h.span
    .class(
      "inline-flex h-5 w-fit shrink-0 items-center justify-center overflow-hidden rounded-4xl border border-transparent bg-secondary px-2 py-0.5 text-xs font-medium whitespace-nowrap text-secondary-foreground"
    )
    .children(label)
)

export function makeGrantsView(
  labels: AgentAuthLocalization,
  locale: Localization
) {
  const agentRow = Def.fragment((h, agent: typeof Agent.Type) =>
    h.div
      .key(agent.id)
      .class("flex min-w-0 flex-col gap-3")
      .children(
        h.div
          .class("flex items-center gap-3")
          .children(
            h.div
              .class(
                "flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted"
              )
              .children(icon(h, "bot", "size-4")),
            h.div
              .class("flex min-w-0 flex-1 flex-col")
              .children(
                h.span
                  .class("truncate text-sm font-semibold")
                  .children(agent.name),
                h.span
                  .class("truncate text-xs text-muted-foreground")
                  .children(agent.host)
              ),
            badge(
              h,
              agent.mode === "autonomous"
                ? labels.autonomousAgent
                : labels.delegatedAgent
            )
          ),
        h.div.class("flex flex-col gap-2 pl-13").children(
          ...Array.map(agent.grants, (grant) =>
            h.div
              .key(grant.capability)
              .class("flex items-center gap-2")
              .children(
                h.div
                  .class("flex min-w-0 flex-1 flex-col")
                  .children(
                    h.span.class("truncate text-sm").children(grant.capability),
                    Option.isSome(grant.maybeDescription) &&
                      h.span
                        .class("truncate text-xs text-muted-foreground")
                        .children(grant.maybeDescription.value)
                  ),
                badge(h, labels[grant.status]),
                grant.status === "active" &&
                  button(h, {
                    size: "icon-sm",
                    variant: "ghost",
                    props: { type: "button" },
                    onPress: Message.SelectedGrant({
                      agentId: agent.id,
                      capability: grant.capability
                    })
                  })
                    .attr("aria-label", `${labels.revoke} ${grant.capability}`)
                    .children(icon(h, "close", "size-4"))
              )
          )
        )
      )
  )

  const revokeDialog = Def.fragment(
    (
      h,
      {
        capability,
        busy,
        failed
      }: { capability: string; busy: boolean; failed: boolean }
    ) =>
      h.dialog
        .modal(true)
        .attrs({
          role: "alertdialog",
          "aria-labelledby": h.id("revoke-title"),
          "aria-describedby": h.id("revoke-description")
        })
        .class(
          "fixed inset-0 m-auto w-full max-w-xs rounded-xl bg-popover p-0 text-popover-foreground ring-1 ring-foreground/10 backdrop:bg-black/10 backdrop:backdrop-blur-xs sm:max-w-sm"
        )
        .on("cancel", Message.CancelledRevoke(), { preventDefault: true })
        .children(
          h.div
            .class("grid gap-4 p-4")
            .children(
              h.div
                .class(
                  "grid place-items-center gap-1.5 text-center sm:grid-cols-[auto_1fr] sm:place-items-start sm:gap-x-4 sm:text-left"
                )
                .children(
                  h.div
                    .class(
                      "mb-2 inline-flex size-10 items-center justify-center rounded-md bg-muted sm:row-span-2"
                    )
                    .children(icon(h, "shield", "size-6")),
                  h.h3
                    .id(h.id("revoke-title"))
                    .class("text-base font-medium")
                    .children(labels.revokeTitle),
                  h.p
                    .id(h.id("revoke-description"))
                    .class(
                      "text-sm text-balance text-muted-foreground sm:col-start-2 md:text-pretty"
                    )
                    .children(labels.revokeDescription)
                ),
              h.code
                .class("rounded-lg bg-muted p-3 text-xs break-all")
                .children(capability),
              failed &&
                h.p.attr("role", "alert").children(locale.errors.generic)
            ),
          h.div
            .class(
              "flex flex-col-reverse gap-2 border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
            )
            .children(
              button(h, {
                element: h.button
                  .ref(cancelRef)
                  .on(
                    "keydown",
                    ({ key, shift, ctrl, alt, meta }) =>
                      key === "Tab" && shift && !ctrl && !alt && !meta
                        ? Message.WrappedDialogTab({ reverse: true })
                        : undefined,
                    { preventDefault: true }
                  ),
                variant: "outline",
                props: { type: "button", disabled: busy },
                onPress: Message.CancelledRevoke()
              })
                .attr("autofocus", "")
                .children(locale.settings.cancel),
              button(h, {
                element: h.button
                  .ref(confirmRef)
                  .on(
                    "keydown",
                    ({ key, shift, ctrl, alt, meta }) =>
                      key === "Tab" &&
                      (!shift || busy) &&
                      !ctrl &&
                      !alt &&
                      !meta
                        ? Message.WrappedDialogTab({ reverse: false })
                        : undefined,
                    { preventDefault: true }
                  ),
                variant: "destructive",
                loading: busy,
                props: { type: "button" },
                onPress: Message.ConfirmedRevoke()
              }).children(labels.confirmRevoke)
            )
        )
  )

  return Def.view((h, { phase, agents }) =>
    h.section.class("flex min-w-0 flex-col gap-3", h.props.className).children(
      h.div
        .class("flex flex-col gap-1")
        .children(
          h.h2.class("text-sm font-semibold").children(labels.agents),
          h.p
            .class("text-xs text-muted-foreground")
            .children(labels.agentsDescription)
        ),
      card(h)
        .class("py-0!")
        .children(
          cardContent(h)
            .class("flex flex-col gap-5 p-4")
            .attr("aria-busy", Phase.is("Loading")(phase) ? "true" : "false")
            .children(
              Phase.is("Loading")(phase) &&
                h.div.class("h-24 animate-pulse rounded-xl bg-muted"),
              Phase.is("Loading")(phase) &&
                h.div.class("h-24 animate-pulse rounded-xl bg-muted"),
              Phase.is("ListFailed")(phase) &&
                h.p.attr("role", "alert").children(locale.errors.generic),
              Phase.is("Ready")(phase) &&
                Array.isReadonlyArrayEmpty(agents) &&
                h.div
                  .class("flex items-center gap-3 text-muted-foreground")
                  .children(
                    icon(h, "bot", "size-5"),
                    h.p.class("text-sm").children(labels.noAgents)
                  ),
              ...Array.map(agents, (agent) => agentRow(h, agent))
            )
        ),
      (Phase.is("Confirming")(phase) || Phase.is("Revoking")(phase)) &&
        revokeDialog(h, {
          capability: phase.capability,
          busy: Phase.is("Revoking")(phase),
          failed: Phase.is("Confirming")(phase) && phase.failed
        })
    )
  )
}
