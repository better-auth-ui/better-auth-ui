import type { DeviceAuthorizationAuthClient } from "@better-auth-ui/core/plugins/device-authorization"
import { Array, Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "#ui/button"
import {
  card,
  cardContent,
  cardHeader,
  cardTitle,
  cardFooter
} from "../../ui/card"
import type { DeviceOptions } from "../device-authorization-plugin"
import {
  Code,
  Decision,
  deviceCommands,
  Verification,
  Viewer
} from "./commands"

const Phase = UiSchema.TaggedEnum({
  Entry: { code: Code, invalid: Schema.Boolean },
  Verifying: { code: Code },
  Review: { code: Code, viewer: Viewer },
  Deciding: { code: Code, viewer: Viewer, decision: Decision },
  Finished: { approved: Schema.Boolean }
})
const Message = UiSchema.TaggedEnum({
  EditedCode: { code: Code },
  SubmittedCode: {},
  VerifiedCode: { result: Verification },
  SelectedDecision: { decision: Decision },
  SettledDecision: { success: Schema.Boolean },
  PressedReturn: {}
})
export const DeviceEvent = UiSchema.TaggedEnum({
  RequestedSignIn: { code: Code },
  RequestedReturn: {}
})
const Def = Html.component({
  name: "DeviceAuthorization",
  model: Phase,
  props: Schema.Struct({ className: Schema.optionalKey(Schema.String) }),
  message: Message,
  events: DeviceEvent,
  restore: false
})

function normalize(value: string) {
  return /^[a-zA-Z0-9-]*$/u.test(value.trim())
    ? value.trim().replaceAll("-", "").toUpperCase()
    : ""
}

export function makeDeviceAuthorization(
  options: DeviceOptions,
  client: DeviceAuthorizationAuthClient,
  search = new URLSearchParams()
) {
  const { userCodeLength: length, localization: copy } = options
  const commands = deviceCommands(client)
  const verify = (code: Redacted.Redacted) =>
    commands.verifyDeviceCode
      .make({ code })
      .pipe(Command.map((result) => Message.VerifiedCode({ result })))
  const invalid = Phase.Entry({ code: Redacted.make(""), invalid: true })
  const entry = Def.fragment(
    (h, code: Redacted.Redacted, busy: boolean, error: boolean) => {
      const value = Redacted.value(code)
      const split = Math.ceil(length / 2)
      const slots = (start: number, count: number) =>
        h.div
          .class("flex min-w-0")
          .children(
            ...Array.makeBy(count, (i) =>
              h.span
                .class(
                  "flex h-9 w-9 min-w-0 items-center justify-center border-y border-r first:rounded-l-md first:border-l last:rounded-r-md",
                  i + start === value.length && "bg-muted"
                )
                .children(value[i + start] ?? "")
            )
          )
      return card(h, {
        className: `w-full max-w-sm ${h.props.className ?? ""}`
      }).children(
        cardHeader(h).children(
          cardTitle(h).children(copy.deviceAuthorization),
          h.p
            .class("text-muted-foreground")
            .children(copy.deviceAuthorizationDescription)
        ),
        cardContent(h).children(
          h.form
            .class("grid gap-5")
            .attrs({
              "aria-label": copy.deviceAuthorization,
              "aria-busy": busy ? "true" : "false",
              method: "post"
            })
            .on("submit", () => Message.SubmittedCode(), {
              preventDefault: "always"
            })
            .children(
              h.div.class("grid min-w-0 gap-2").children(
                h.label
                  .attr("for", h.id("code"))
                  .class("font-medium")
                  .children(copy.deviceCode),
                h.div
                  .class(
                    "relative flex min-w-0 items-center justify-center gap-2 rounded-md focus-within:ring-2 focus-within:ring-ring"
                  )
                  .children(
                    h.input
                      .key(busy ? "checking" : "editing")
                      .id(h.id("code"))
                      .class(
                        "absolute inset-0 h-full w-full cursor-text opacity-0"
                      )
                      .attrs({
                        name: "userCode",
                        autocomplete: "one-time-code",
                        type: "text",
                        value,
                        "aria-invalid": error ? "true" : "false",
                        "aria-describedby": error ? h.id("error") : undefined
                      })
                      .disabled(busy)
                      .on("input", ({ value: input }) =>
                        Message.EditedCode({
                          code: Redacted.make(normalize(input))
                        })
                      ),
                    h.div
                      .attr("aria-hidden", "true")
                      .class(
                        "pointer-events-none flex min-w-0 items-center gap-2"
                      )
                      .children(
                        slots(0, split),
                        length > 1 && "−",
                        length > 1 && slots(split, length - split)
                      )
                  ),
                error &&
                  h.p
                    .id(h.id("error"))
                    .attr("role", "alert")
                    .class("text-destructive")
                    .children(copy.invalidDeviceCode)
              ),
              Button(h, {
                props: {
                  type: "submit",
                  disabled: busy || value.length !== length
                }
              }).children(copy.continue)
            )
        )
      )
    }
  )
  const review = Def.fragment(
    (h, viewer: typeof Viewer.Type, code: Redacted.Redacted, busy: boolean) =>
      card(h, { className: `w-full max-w-lg ${h.props.className ?? ""}` })
        .attr("aria-busy", busy ? "true" : "false")
        .children(
          cardHeader(h)
            .class("justify-items-center gap-5 text-center")
            .children(
              h.span
                .attr("aria-hidden", "true")
                .class(
                  "grid size-16 place-items-center rounded-full bg-muted text-lg"
                )
                .children(
                  (viewer.name || viewer.email).slice(0, 2).toUpperCase()
                ),
              h.div
                .class("grid gap-1")
                .children(
                  cardTitle(h).children(copy.approveDevice),
                  h.p
                    .class("text-muted-foreground")
                    .children(copy.approveDeviceDescription)
                ),
              h.div
                .class("grid gap-1 break-all text-muted-foreground")
                .children(
                  h.span.children(copy.signedInAs),
                  h.span
                    .class("font-medium text-foreground")
                    .children(viewer.name || viewer.email),
                  !!viewer.name && h.span.children(viewer.email)
                )
            ),
          cardContent(h).children(
            h.div
              .class(
                "grid justify-items-center gap-2 rounded-lg bg-muted/50 p-5"
              )
              .children(
                h.p.class("text-muted-foreground").children(copy.deviceCode),
                h.p
                  .class(
                    "break-all font-mono text-2xl font-semibold tracking-widest"
                  )
                  .children(Redacted.value(code))
              )
          ),
          cardFooter(h)
            .class("gap-3")
            .children(
              Button(h, {
                props: { type: "button", disabled: busy },
                class: "h-11 flex-1",
                variant: "secondary",
                onPress: Message.SelectedDecision({ decision: "deny" })
              }).children(copy.deny),
              Button(h, {
                props: { type: "button", disabled: busy },
                class: "h-11 flex-1",
                onPress: Message.SelectedDecision({ decision: "approve" })
              }).children(copy.approve)
            )
        )
  )
  const finished = Def.fragment((h, approved: boolean) =>
    card(h, {
      className: `w-full max-w-sm ${h.props.className ?? ""}`
    }).children(
      cardHeader(h)
        .attr("role", "status")
        .class("justify-items-center text-center")
        .children(
          h.svg
            .attrs({
              "aria-hidden": "true",
              viewBox: "0 0 24 24",
              fill: "none",
              stroke: "currentColor",
              "stroke-width": "2",
              "stroke-linecap": "round"
            })
            .class(
              "mb-1 size-10",
              approved ? "text-primary" : "text-destructive"
            )
            .children(
              h.path.attr(
                "d",
                approved
                  ? "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M8 12l3 3 5-6"
                  : "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9l6 6 M15 9l-6 6"
              )
            ),
          cardTitle(h).children(
            approved ? copy.deviceApproved : copy.deviceDenied
          ),
          h.p
            .class("text-muted-foreground")
            .children(
              approved
                ? copy.deviceApprovedDescription
                : copy.deviceDeniedDescription
            )
        ),
      cardFooter(h).children(
        Button(h, {
          props: { type: "button" },
          class: "w-full",
          onPress: Message.PressedReturn()
        }).children(copy.returnToApplication)
      )
    )
  )
  return Def.make({
    init: ($) => {
      const value = normalize(search.get("user_code") ?? "")
      if (
        search.has("user_code") &&
        (search.getAll("user_code").length !== 1 || value.length > length)
      )
        return $.set(invalid)
      const code = Redacted.make(value)
      return value.length === length
        ? $.set(Phase.Verifying({ code })).run(verify(code))
        : $.set(Phase.Entry({ code, invalid: false }))
    },
    update: {
      EditedCode: ($, { code }) => {
        if (!Phase.is("Entry")($.model)) return $
        const size = Redacted.value(code).length
        if (size > length) return $.set(invalid)
        return size === length
          ? $.set(Phase.Verifying({ code })).run(verify(code))
          : $.set(Phase.Entry({ code, invalid: false }))
      },
      SubmittedCode: ($) => {
        if (!Phase.is("Entry")($.model)) return $
        const { code } = $.model
        if (Redacted.value(code).length !== length) return $.set(invalid)
        return $.set(Phase.Verifying({ code })).run(verify(code))
      },
      VerifiedCode: ($, { result }) => {
        if (!Phase.is("Verifying")($.model)) return $
        const { code } = $.model
        return Verification.match(result, {
          SignIn: () => $.emit(DeviceEvent.RequestedSignIn({ code })),
          Invalid: () => $.set(invalid),
          Reviewed: ({ viewer }) => $.set(Phase.Review({ code, viewer })),
          Finished: ({ approved }) => $.set(Phase.Finished({ approved }))
        })
      },
      SelectedDecision: ($, { decision }) => {
        if (!Phase.is("Review")($.model)) return $
        const { viewer, code } = $.model
        return $.set(Phase.Deciding({ viewer, code, decision })).run(
          commands[decision]
            .make({ viewer, code })
            .pipe(
              Command.map((success) => Message.SettledDecision({ success }))
            )
        )
      },
      SettledDecision: ($, { success }) => {
        if (!Phase.is("Deciding")($.model)) return $
        return $.set(
          success
            ? Phase.Finished({ approved: $.model.decision === "approve" })
            : invalid
        )
      },
      PressedReturn: ($) =>
        Phase.is("Finished")($.model)
          ? $.emit(DeviceEvent.RequestedReturn())
          : $
    },
    view: (h, model) =>
      Phase.match(model, {
        Entry: ({ code, invalid: error }) => entry(h, code, false, error),
        Verifying: ({ code }) => entry(h, code, true, false),
        Review: ({ viewer, code }) => review(h, viewer, code, false),
        Deciding: ({ viewer, code }) => review(h, viewer, code, true),
        Finished: ({ approved }) => finished(h, approved)
      })
  })
}
