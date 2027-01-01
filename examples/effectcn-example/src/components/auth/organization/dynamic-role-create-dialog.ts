import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import {
  CreateDynamicRole,
  DynamicRoleCreateResult,
  DynamicRoleGrant,
  DynamicRoleOptions,
  DynamicRoleOptionsResult,
  matchesDynamicRoleReceipt,
  ReadDynamicRoleOptions,
  validRoleOptions
} from "./dynamic-role-create-commands"

import {
  DynamicRolePermissionLabels,
  permissionGroups
} from "./dynamic-role-permission-labels"

const Options = UiSchema.TaggedEnum({
  Loading: {},
  Ready: { options: Schema.Redacted(DynamicRoleOptions) },
  Denied: {},
  Unavailable: {}
})
const draft = Schema.Redacted(
  Schema.Struct({ name: Schema.String, grants: Schema.Array(DynamicRoleGrant) })
)
const Feedback = Schema.Literals([
  "required",
  "invalid",
  "denied",
  "nameTaken",
  "limit",
  "unavailable"
])
const Phase = UiSchema.TaggedEnum({
  Closed: {},
  Editing: { draft, feedback: Schema.optionalKey(Feedback) },
  Pending: { draft },
  Unconfirmed: { draft }
})
const Message = UiSchema.TaggedEnum({
  OptionsSettled: { result: DynamicRoleOptionsResult },
  ReloadOptions: {},
  Opened: {},
  Dismissed: {},
  NameChanged: { name: Schema.String },
  GrantChanged: { ...DynamicRoleGrant.fields, checked: Schema.Boolean },
  Submitted: {},
  Settled: { result: DynamicRoleCreateResult },
  FocusedTrigger: {}
})
const Event = UiSchema.TaggedEnum({ Reconcile: {}, FocusFallback: {} })

const Create = Html.component({
  name: "DynamicRoleCreateAction",
  props: Schema.Struct({
    organizationId: Schema.String,
    permissionLabels: Schema.optionalKey(DynamicRolePermissionLabels)
  }),
  model: Schema.Struct({
    options: Options,
    phase: Phase,
    confirmedName: Schema.NullOr(Schema.Redacted(Schema.String))
  }),
  message: Message,
  events: Event,
  restore: false
})

const trigger = Html.ref("DynamicRoleCreateTrigger", "button")
const restoreFocus = HtmlCommand.focus(trigger, () => Message.FocusedTrigger())
const copy = {
  required: "Enter a role name.",
  invalid: "Enter a valid role name and permissions.",
  denied:
    "You do not have permission to create this role with the selected grants.",
  nameTaken: "That role name is already in use.",
  limit: "You have reached the role limit for this organization.",
  unavailable: "Could not create the role. Try again.",
  unconfirmed:
    "Could not confirm role creation. Check whether the role exists before trying again."
}

const optionsFor = (state: typeof Options.Type) =>
  Options.is("Ready")(state) ? Redacted.value(state.options) : undefined
const offered = (
  options: typeof DynamicRoleOptions.Type,
  { resource, action }: typeof DynamicRoleGrant.Type
) =>
  Object.hasOwn(options.permissions, resource) &&
  options.permissions[resource]?.includes(action) === true
const permissionFor = (grants: readonly (typeof DynamicRoleGrant.Type)[]) => {
  const groups = new Map<string, string[]>()
  for (const { resource, action } of grants) {
    const group = groups.get(resource)
    if (group) group.push(action)
    else groups.set(resource, [action])
  }
  return Object.fromEntries(groups)
}
const read = (organizationId: string) =>
  ReadDynamicRoleOptions.make({ organizationId }).pipe(
    Command.map((result) => Message.OptionsSettled({ result }))
  )

const permissionFields = Create.fragment(
  (
    h,
    options: typeof DynamicRoleOptions.Type,
    chosen: readonly (typeof DynamicRoleGrant.Type)[],
    disabled: boolean
  ) => {
    const groups = permissionGroups(
      options.permissions,
      h.props.permissionLabels
    )
    if (groups.length === 0)
      return h.p
        .class("text-sm text-muted-foreground")
        .children("No permissions are available to delegate.")
    return h.div.class("grid gap-3").children(
      groups.map(({ resource, resourceLabel, actions }) =>
        h.fieldset
          .key(resource)
          .class("grid gap-2 rounded-md border px-3 py-2")
          .children(
            h.legend.class("px-1 text-sm font-medium").children(resourceLabel),
            actions.map(({ action, display }) =>
              h.label
                .key(action)
                .class("flex items-center gap-2 text-sm")
                .children(
                  h.input
                    .attrs({
                      type: "checkbox",
                      "aria-label": `${resourceLabel}: ${display}`
                    })
                    .class("size-4 accent-primary")
                    .checked(
                      chosen.some(
                        (grant) =>
                          grant.resource === resource && grant.action === action
                      )
                    )
                    .disabled(disabled)
                    .on("change", ({ checked }) =>
                      Message.GrantChanged({ resource, action, checked })
                    ),
                  display
                )
            )
          )
      )
    )
  }
)

const optionsStatus = Create.fragment((h, options: typeof Options.Type) => {
  if (Options.is("Loading")(options))
    return h.p
      .attr("role", "status")
      .class("text-sm")
      .children("Checking create options…")
  if (Options.is("Unavailable")(options))
    return h.div.class("flex flex-wrap items-center gap-2").children(
      h.p
        .attr("role", "status")
        .class("text-sm")
        .children("Could not load create options."),
      h.button
        .attr("type", "button")
        .class(buttonVariants({ size: "sm", variant: "outline" }))
        .on("click", Message.ReloadOptions())
        .children("Refresh create options")
    )
  return null
})

const createDialog = Create.fragment(
  (
    h,
    phase: Exclude<typeof Phase.Type, { readonly _tag: "Closed" }>,
    options: typeof Options.Type
  ) => {
    const { name, grants } = Redacted.value(phase.draft)
    const pending = Phase.is("Pending")(phase)
    const unconfirmed = Phase.is("Unconfirmed")(phase)
    const feedback = Phase.is("Editing")(phase) ? phase.feedback : undefined
    const error = unconfirmed ? copy.unconfirmed : feedback && copy[feedback]
    const available = optionsFor(options)
    return h.dialog
      .modal(true)
      .attrs({
        "aria-labelledby": h.id("title"),
        "aria-describedby": h.id("description")
      })
      .class(
        "fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl bg-popover p-4 text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs"
      )
      .on("cancel", Message.Dismissed(), { preventDefault: "always" })
      .children(
        h.form
          .class("grid min-w-0 gap-4")
          .attrs({
            "aria-labelledby": h.id("title"),
            "aria-busy": pending ? "true" : undefined,
            novalidate: ""
          })
          .on("submit", Message.Submitted(), { preventDefault: "always" })
          .children(
            h.div
              .class("grid gap-1")
              .children(
                h.h2
                  .id(h.id("title"))
                  .class("font-medium")
                  .children("Create role"),
                h.p
                  .id(h.id("description"))
                  .class("text-sm text-muted-foreground")
                  .children(
                    "Choose the permissions to grant this role in the opened organization."
                  )
              ),
            h.div.class("grid gap-2").children(
              h.label
                .attr("for", h.id("name"))
                .class("text-sm font-medium")
                .children("Name"),
              h.input
                .id(h.id("name"))
                .attrs({
                  type: "text",
                  name: "name",
                  autofocus: "",
                  required: "",
                  readonly: unconfirmed ? "" : undefined
                })
                .class(inputVariants())
                .value(name)
                .disabled(pending)
                .on("input", ({ value }) =>
                  Message.NameChanged({ name: value })
                )
            ),
            available &&
              permissionFields(h, available, grants, pending || unconfirmed),
            optionsStatus(h, options),
            error &&
              h.p
                .attr("role", "alert")
                .class("text-sm text-destructive")
                .children(error),
            pending &&
              h.p
                .attr("role", "status")
                .class("sr-only")
                .children("Creating role…"),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attr("type", "button")
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.Dismissed())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants())
                .disabled(pending || unconfirmed || !available)
                .children("Create role")
            )
          )
      )
  }
)

export const DynamicRoleCreateAction = Create.make({
  init: ($) =>
    $.set({
      phase: Phase.Closed(),
      options: Options.Loading(),
      confirmedName: null
    }).run(read($.props.organizationId)),
  update: {
    OptionsSettled: ($, { result }) => {
      if (!Options.is("Loading")($.model.options)) return $
      return $.evolve({
        options: DynamicRoleOptionsResult.match(result, {
          Denied: () => Options.Denied(),
          Unavailable: () => Options.Unavailable(),
          Loaded: ({ options }) =>
            validRoleOptions(Redacted.value(options), $.props.organizationId)
              ? Options.Ready({ options })
              : Options.Unavailable()
        })
      })
    },
    ReloadOptions: ($) =>
      Options.is("Unavailable")($.model.options)
        ? $.evolve({ options: Options.Loading() }).run(
            read($.props.organizationId)
          )
        : $,
    Opened: ($) =>
      Phase.is("Closed")($.model.phase) && Options.is("Ready")($.model.options)
        ? $.evolve({
            phase: Phase.Editing({
              draft: Redacted.make({ name: "", grants: [] })
            }),
            confirmedName: null
          })
        : $,
    Dismissed: ($) => {
      if (
        Phase.is("Closed")($.model.phase) ||
        Phase.is("Pending")($.model.phase)
      )
        return $
      const closed = $.evolve({ phase: Phase.Closed() })
      return Options.is("Ready")($.model.options)
        ? closed.run(restoreFocus)
        : closed.emit(Event.FocusFallback())
    },
    NameChanged: ($, { name }) => {
      const { phase } = $.model
      if (!Phase.is("Editing")(phase)) return $
      const { grants } = Redacted.value(phase.draft)
      return $.evolve({
        phase: Phase.Editing({
          draft: Redacted.make({ name, grants }),
          ...(phase.feedback === "denied" && { feedback: "denied" as const })
        })
      })
    },
    GrantChanged: ($, { resource, action, checked }) => {
      const { phase } = $.model
      const available = optionsFor($.model.options)
      if (
        !Phase.is("Editing")(phase) ||
        !available ||
        !offered(available, { resource, action })
      )
        return $
      const { name, grants } = Redacted.value(phase.draft)
      const others = grants.filter(
        (grant) => !(grant.resource === resource && grant.action === action)
      )
      const next = checked ? [...others, { resource, action }] : others
      return $.evolve({
        phase: Phase.Editing({ draft: Redacted.make({ name, grants: next }) })
      })
    },
    Submitted: ($) => {
      const { phase } = $.model
      const available = optionsFor($.model.options)
      if (!Phase.is("Editing")(phase) || !available) return $
      const { name, grants } = Redacted.value(phase.draft)
      const role = name.trim()
      if (!role)
        return $.evolve({
          phase: Phase.Editing({ draft: phase.draft, feedback: "required" })
        })
      if (!grants.every((grant) => offered(available, grant))) return $
      return $.evolve({ phase: Phase.Pending({ draft: phase.draft }) }).run(
        CreateDynamicRole.make({
          organizationId: $.props.organizationId,
          draft: Redacted.make({ role, permission: permissionFor(grants) })
        }).pipe(Command.map((result) => Message.Settled({ result })))
      )
    },
    Settled: ($, { result }) => {
      const { phase } = $.model
      if (!Phase.is("Pending")(phase)) return $
      const { name, grants } = Redacted.value(phase.draft)
      const uncertain = () =>
        $.evolve({ phase: Phase.Unconfirmed({ draft: phase.draft }) }).emit(
          Event.Reconcile()
        )
      const failed = (feedback: typeof Feedback.Type) =>
        $.evolve({ phase: Phase.Editing({ draft: phase.draft, feedback }) })
      return DynamicRoleCreateResult.match(result, {
        Created: ({ receipt }) => {
          const value = Redacted.value(receipt)
          return matchesDynamicRoleReceipt(value, $.props.organizationId, {
            role: name,
            permission: permissionFor(grants)
          })
            ? $.evolve({
                phase: Phase.Closed(),
                confirmedName: Redacted.make(value.role.role)
              })
                .run(restoreFocus)
                .emit(Event.Reconcile())
            : uncertain()
        },
        Denied: () =>
          $.evolve({
            options: Options.Loading(),
            phase: Phase.Editing({
              draft: Redacted.make({ name, grants: [] }),
              feedback: "denied"
            })
          })
            .run(read($.props.organizationId))
            .emit(Event.Reconcile()),
        Invalid: () => failed("invalid"),
        NameTaken: () => failed("nameTaken"),
        LimitReached: () => failed("limit"),
        Unavailable: () => failed("unavailable"),
        Unconfirmed: uncertain
      })
    },
    FocusedTrigger: ($) => $
  },
  view: (h, { phase, options, confirmedName }) =>
    h.div.class("flex flex-wrap items-center gap-2").children(
      Options.is("Ready")(options) &&
        h.button
          .ref(trigger)
          .attrs({ type: "button", "aria-haspopup": "dialog" })
          .class(buttonVariants({ size: "sm" }))
          .on("click", Message.Opened())
          .children("Create role"),
      Phase.is("Closed")(phase) &&
        Options.is("Unavailable")(options) &&
        optionsStatus(h, options),
      confirmedName &&
        h.p
          .attr("role", "status")
          .class("text-sm")
          .children(`Role created: ${Redacted.value(confirmedName)}.`),
      !Phase.is("Closed")(phase) && createDialog(h, phase, options)
    )
})
