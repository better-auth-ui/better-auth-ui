import { Match, Option, Schema, Stream } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { evolve } from "effect/ui/UiStruct"
import { buttonVariants } from "#ui/button"
import { inputAddon, inputGroup, inputVariants } from "#ui/input"
import {
  CreateOrganization,
  CreationDenialCodeSchema,
  CreationEligibilitySchema,
  defaultOrganizationSlugPrefix,
  maxOrganizationSlugLength,
  organizationBillingCodeField,
  organizationBillingCodeValueField,
  organizationModelFieldsField,
  OrganizationSnapshotSchema,
  SnapshotResult
} from "./commands"
import { slugPattern as validSlug } from "../../../organization-route-config"
import {
  canCheckSlug,
  CheckOrganizationSlug,
  creationSlugFields,
  hidesSlug,
  sanitizeSlug,
  SlugCheck,
  SlugCheckResult,
  slugCheckCopy
} from "./organization-slug-check"
import { createLabel, description, organizationIcon } from "./presentation"

const Draft = Schema.Struct({
  name: Schema.String,
  slug: Schema.String,
  slugEdited: Schema.Boolean,
  ...organizationBillingCodeValueField
})
const Feedback = Schema.Literals([
  "invalid",
  "taken",
  "generation-exhausted",
  "signed-out",
  "unavailable"
])
const Phase = UiSchema.TaggedEnum({
  Closed: {},
  Editing: {
    draft: Draft,
    maybeFeedback: Schema.Option(Feedback),
    slugCheck: SlugCheck
  },
  Submitting: { draft: Draft },
  Denied: { draft: Draft, code: CreationDenialCodeSchema }
})
const Message = UiSchema.TaggedEnum({
  OpenedDialog: {},
  DismissedDialog: {},
  EditedName: { value: Schema.String },
  EditedSlug: { value: Schema.String },
  EditedBillingCode: { value: Schema.String },
  SettledSlugCheck: { slug: Schema.String, result: SlugCheckResult },
  HidSlugCheck: {},
  SubmittedForm: {},
  SettledCreation: { result: SnapshotResult }
})
export const CreateOrganizationDialogEvent = UiSchema.TaggedEnum({
  OrganizationCreated: { snapshot: OrganizationSnapshotSchema },
  DialogDismissed: {}
})

export { creationSlugFields }

export const creationOptionsFields = {
  ...creationSlugFields,
  organizationOptions: Schema.optionalKey(
    Schema.Struct({
      ...creationSlugFields.organizationOptions.schema.fields,
      ...organizationModelFieldsField
    })
  )
}

const props = Schema.Struct({
  ...creationOptionsFields,
  className: Schema.optionalKey(Schema.String),
  disabled: Schema.optionalKey(Schema.Boolean),
  creationEligibility: Schema.optionalKey(CreationEligibilitySchema),
  triggerStyle: Schema.optionalKey(Schema.Literals(["button", "menu-item"])),
  initiallyOpen: Schema.optionalKey(Schema.Boolean),
  hideTrigger: Schema.optionalKey(Schema.Boolean),
  slugPrefix: Schema.optionalKey(Schema.String)
})
export type CreateOrganizationDialogProps = typeof props.Type

const Def = Html.component({
  name: "CreateOrganizationDialog",
  props,
  model: Phase,
  message: Message,
  events: CreateOrganizationDialogEvent,
  restore: false
})

const maxNameLength = 100
const fieldInputStyle =
  "h-8 rounded-lg bg-transparent px-2.5 py-1 text-base shadow-none focus-visible:ring-ring/50 disabled:bg-input/50 md:text-sm dark:bg-input/30 dark:disabled:bg-input/80"
const actionStyle =
  "h-auto min-h-8 min-w-0 rounded-lg bg-clip-padding px-2.5 py-1 text-sm leading-5 whitespace-normal wrap-anywhere outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50"

export const creationDenialCopy = {
  ORGANIZATION_CREATION_DISABLED: "Organization creation is disabled.",
  ORGANIZATION_LIMIT_REACHED: "You have reached the organization limit."
} satisfies Record<typeof CreationDenialCodeSchema.Type, string>

const createDraft = (options: CreateOrganizationDialogProps) => {
  const field = organizationBillingCodeField(options.organizationOptions)
  const initialCode = field?.defaultValue
  return {
    name: "",
    slug: "",
    slugEdited: false,
    ...(initialCode !== undefined && { billingCode: initialCode })
  }
}
const editing = (draft: typeof Draft.Type, feedback?: typeof Feedback.Type) =>
  Phase.Editing({
    draft,
    maybeFeedback: Option.fromUndefinedOr(feedback),
    slugCheck: SlugCheck.Idle()
  })
const billingCodeInput = (
  options: CreateOrganizationDialogProps,
  draft: typeof Draft.Type
) => {
  const field = organizationBillingCodeField(options.organizationOptions)
  return field && !field.readOnly && draft.billingCode !== undefined
    ? { billingCode: draft.billingCode }
    : {}
}
const stopCheck = Command.interrupt(CheckOrganizationSlug)
const init = Def.init(($) =>
  $.props.initiallyOpen && $.props.creationEligibility?.allowed !== false
    ? editing(createDraft($.props))
    : Phase.Closed()
)
const update = Def.update({
  OpenedDialog: ($) => {
    if (
      !Phase.is("Closed")($.model) ||
      $.props.disabled ||
      $.props.creationEligibility?.allowed === false
    )
      return $
    return $.set(editing(createDraft($.props)))
  },

  DismissedDialog: ($) => {
    if (!Phase.is("Editing")($.model) && !Phase.is("Denied")($.model)) return $
    const next = $.set(Phase.Closed()).emit(
      CreateOrganizationDialogEvent.DialogDismissed()
    )
    return Phase.is("Editing")($.model) &&
      SlugCheck.is("Checking")($.model.slugCheck)
      ? next.run(stopCheck)
      : next
  },

  EditedName: ($, { value }) => {
    if (!Phase.is("Editing")($.model)) return $
    const { draft } = $.model
    return $.set(
      evolve($.model, {
        draft: evolve(draft, {
          name: value,
          slug: draft.slugEdited
            ? draft.slug
            : sanitizeSlug(value.trim()).slice(0, maxOrganizationSlugLength)
        }),
        maybeFeedback: Option.none()
      })
    )
  },

  EditedSlug: ($, { value }) => {
    if (!Phase.is("Editing")($.model) || hidesSlug($.props)) return $
    const slug = sanitizeSlug(value)
    if ($.model.draft.slugEdited && $.model.draft.slug === slug) return $
    const draft = evolve($.model.draft, { slug, slugEdited: true })
    const next = editing(draft)
    if (
      canCheckSlug($.props) &&
      slug.length <= maxOrganizationSlugLength &&
      validSlug.test(slug)
    ) {
      return $.set(evolve(next, { slugCheck: SlugCheck.Checking() })).run(
        CheckOrganizationSlug.make({ slug }).pipe(
          Command.map((result) => Message.SettledSlugCheck({ slug, result }))
        )
      )
    }
    const cleared = $.set(next)
    return SlugCheck.is("Checking")($.model.slugCheck)
      ? cleared.run(stopCheck)
      : cleared
  },

  EditedBillingCode: ($, { value }) => {
    if (!Phase.is("Editing")($.model)) return $
    const field = organizationBillingCodeField($.props.organizationOptions)
    if (!field || field.readOnly) return $
    const billingCode = value === "" ? null : value
    return $.set(
      evolve($.model, {
        draft: evolve($.model.draft, { billingCode }),
        maybeFeedback: Option.none()
      })
    )
  },

  SettledSlugCheck: ($, { slug, result }) =>
    Phase.is("Editing")($.model) &&
    SlugCheck.is("Checking")($.model.slugCheck) &&
    $.model.draft.slug === slug &&
    canCheckSlug($.props)
      ? $.set(evolve($.model, { slugCheck: SlugCheck.Checked({ result }) }))
      : $,

  HidSlugCheck: ($) => {
    if (!Phase.is("Editing")($.model) || canCheckSlug($.props)) return $
    const cleared = $.set(evolve($.model, { slugCheck: SlugCheck.Idle() }))
    return SlugCheck.is("Checking")($.model.slugCheck)
      ? cleared.run(stopCheck)
      : cleared
  },

  SubmittedForm: ($) => {
    if (
      !Phase.is("Editing")($.model) ||
      $.props.creationEligibility?.allowed === false
    )
      return $
    const { draft } = $.model
    const name = draft.name.trim()
    const slug = draft.slug.replaceAll(/^-+|-+$/gu, "")
    const hideSlug = hidesSlug($.props)
    if (
      !name ||
      name.length > maxNameLength ||
      (!hideSlug &&
        (slug.length > maxOrganizationSlugLength || !validSlug.test(slug)))
    ) {
      return $.set(
        evolve($.model, {
          maybeFeedback: Option.some<typeof Feedback.Type>("invalid")
        })
      )
    }
    const next = $.set(Phase.Submitting({ draft }))
    const submitting = SlugCheck.is("Checking")($.model.slugCheck)
      ? next.run(stopCheck)
      : next
    const create = CreateOrganization.make({
      name,
      ...(hideSlug ? {} : { slug }),
      ...billingCodeInput($.props, draft)
    })
    return submitting.run(
      create.pipe(Command.map((result) => Message.SettledCreation({ result })))
    )
  },

  SettledCreation: ($, { result }) => {
    if (!Phase.is("Submitting")($.model)) return $
    const { draft } = $.model
    return SnapshotResult.match(result, {
      Loaded: ({ snapshot }) =>
        $.set(Phase.Closed()).emit(
          CreateOrganizationDialogEvent.OrganizationCreated({ snapshot })
        ),

      Unavailable: () => $.set(editing(draft, "unavailable")),

      SignedOut: () => $.set(editing(draft, "signed-out")),

      InvalidInput: () => $.set(editing(draft, "invalid")),

      CreationDisabled: () =>
        $.set(Phase.Denied({ draft, code: "ORGANIZATION_CREATION_DISABLED" })),

      CreationLimitReached: () =>
        $.set(Phase.Denied({ draft, code: "ORGANIZATION_LIMIT_REACHED" })),

      SlugTaken: () =>
        $.set(
          editing(draft, hidesSlug($.props) ? "generation-exhausted" : "taken")
        )
    })
  }
})

const feedbackCopy = (feedback: typeof Feedback.Type, hideSlug: boolean) =>
  Match.value(feedback).pipe(
    Match.when("invalid", () =>
      hideSlug
        ? "Enter an organization name."
        : "Enter a name and a valid slug."
    ),
    Match.when(
      "generation-exhausted",
      () => "Could not find an available slug. Try again."
    ),
    Match.when("taken", () => "That slug is already in use."),
    Match.when("signed-out", () => "Sign in again to create an organization."),
    Match.when(
      "unavailable",
      () => "Could not create the organization. Try again."
    ),
    Match.exhaustive
  )

const fields = Def.fragment(
  (
    h,
    draft: typeof Draft.Type,
    pending: boolean,
    invalidName: boolean,
    invalidSlug: boolean,
    checkResult: typeof SlugCheckResult.Type | undefined
  ) => {
    const slugPrefix = h.props.slugPrefix ?? defaultOrganizationSlugPrefix
    const field = organizationBillingCodeField(h.props.organizationOptions)
    return h.div.class("grid gap-4").children(
      h.div.class("grid gap-2").children(
        h.label
          .attr("for", h.id("name"))
          .class("text-sm leading-snug font-medium wrap-anywhere")
          .children("Name"),
        h.input
          .id(h.id("name"))
          .class(inputVariants({ class: fieldInputStyle }))
          .attrs({
            name: "name",
            type: "text",
            placeholder: "Enter the organization name",
            maxlength: `${maxNameLength}`,
            required: "",
            autofocus: "",
            "aria-invalid": invalidName ? "true" : undefined,
            "aria-describedby": invalidName ? h.id("error") : undefined
          })
          .value(draft.name)
          .disabled(pending)
          .on("input", ({ value }) => Message.EditedName({ value }))
      ),
      !hidesSlug(h.props) &&
        h.div.class("grid gap-2").children(
          h.label
            .attr("for", h.id("slug"))
            .class("text-sm leading-snug font-medium wrap-anywhere")
            .children("Slug"),
          inputGroup(h, {
            class:
              "h-auto min-h-8 min-w-0 rounded-lg bg-transparent shadow-none focus-within:ring-ring/50 dark:bg-input/30 [&>input]:h-8 [&>input]:-my-px"
          }).children(
            slugPrefix !== "" &&
              inputAddon(h, {
                class:
                  "block max-w-1/2 self-center rounded-none bg-transparent py-1 pl-2 pr-0 text-sm font-medium whitespace-normal wrap-anywhere first:rounded-none first:border-r-0 last:rounded-none last:border-l-0"
              })
                .attr("aria-hidden", "true")
                .children(slugPrefix),
            h.input
              .id(h.id("slug"))
              .class(
                inputVariants({
                  class: `${fieldInputStyle} rounded-none dark:bg-transparent dark:disabled:bg-transparent ${slugPrefix !== "" ? "pl-1.5" : ""}`
                })
              )
              .attrs({
                name: "slug",
                type: "text",
                placeholder: "organization-slug",
                maxlength: `${maxOrganizationSlugLength}`,
                required: "",
                spellcheck: "false",
                "aria-invalid":
                  invalidSlug || checkResult === "taken" ? "true" : undefined,
                "aria-describedby": invalidSlug
                  ? h.id("error")
                  : checkResult && checkResult !== "unsupported"
                    ? h.id("slug-check")
                    : undefined
              })
              .value(draft.slug)
              .disabled(pending)
              .on("input", ({ value }) => Message.EditedSlug({ value }))
          ),
          checkResult &&
            checkResult !== "unsupported" &&
            h.p
              .id(h.id("slug-check"))
              .attr("role", "status")
              .class(
                checkResult === "taken"
                  ? "text-sm text-destructive"
                  : "text-sm text-muted-foreground"
              )
              .children(slugCheckCopy[checkResult])
        ),
      field &&
        h.div.class("grid gap-2").children(
          h.label
            .attr("for", h.id("billingCode"))
            .class("text-sm leading-snug font-medium wrap-anywhere")
            .children(field.label),
          h.input
            .id(h.id("billingCode"))
            .class(inputVariants({ class: fieldInputStyle }))
            .attrs({
              name: "billingCode",
              type: "text",
              readonly: field.readOnly ? "" : undefined
            })
            .value(draft.billingCode ?? "")
            .disabled(pending)
            .on("input", ({ value }) => Message.EditedBillingCode({ value }))
        )
    )
  }
)

const dialog = Def.fragment(
  (h, phase: Exclude<typeof Phase.Type, { _tag: "Closed" }>) => {
    const pending = Phase.is("Submitting")(phase)
    const maybeFeedback = Phase.is("Editing")(phase)
      ? phase.maybeFeedback
      : Option.none<typeof Feedback.Type>()
    const invalid = Option.contains(maybeFeedback, "invalid")
    const eligibility = h.props.creationEligibility
    const denial = Phase.is("Denied")(phase)
      ? phase.code
      : eligibility?.allowed === false && eligibility.code
    const feedback = denial
      ? creationDenialCopy[denial]
      : Option.getOrUndefined(
          Option.map(maybeFeedback, (value) =>
            feedbackCopy(value, hidesSlug(h.props))
          )
        )
    return h.dialog
      .modal(true)
      .class(
        "fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-none rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none backdrop:bg-black/10 backdrop:backdrop-blur-xs sm:max-w-sm"
      )
      .attrs({
        "aria-labelledby": h.id("title"),
        "aria-describedby": h.id("description")
      })
      .on("cancel", Message.DismissedDialog(), { preventDefault: "always" })
      .children(
        h.form
          .class("flex flex-col gap-6")
          .attrs({ "aria-labelledby": h.id("title"), novalidate: "" })
          .on("submit", Message.SubmittedForm(), { preventDefault: "always" })
          .children(
            h.div
              .class("flex flex-col gap-2")
              .children(
                h.h2
                  .id(h.id("title"))
                  .class(
                    "flex items-center gap-2 pr-5 text-base leading-none font-medium wrap-anywhere [&_svg]:size-6"
                  )
                  .children(organizationIcon(h, "briefcase"), createLabel),
                h.p
                  .id(h.id("description"))
                  .class("text-sm text-muted-foreground")
                  .children(description)
              ),
            h.button
              .attrs({ type: "button", "aria-label": "Close" })
              .class(
                buttonVariants({
                  variant: "ghost",
                  size: "icon-sm",
                  class:
                    "absolute top-2 right-2 rounded-[min(var(--radius-md),12px)] text-sm leading-5 outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:hover:bg-muted/50 [&_svg]:size-4"
                })
              )
              .disabled(pending)
              .on("click", Message.DismissedDialog())
              .children(organizationIcon(h, "close")),
            fields(
              h,
              phase.draft,
              pending || Phase.is("Denied")(phase),
              invalid &&
                (!phase.draft.name.trim() ||
                  phase.draft.name.trim().length > maxNameLength),
              invalid || Option.contains(maybeFeedback, "taken"),
              !feedback &&
                canCheckSlug(h.props) &&
                Phase.is("Editing")(phase) &&
                SlugCheck.is("Checked")(phase.slugCheck)
                ? phase.slugCheck.result
                : undefined
            ),
            feedback !== undefined &&
              h.p
                .id(h.id("error"))
                .attr("role", "alert")
                .class("text-sm text-destructive")
                .children(feedback),
            h.div
              .class(
                "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end"
              )
              .children(
                h.button
                  .attr("type", "button")
                  .class(
                    buttonVariants({
                      variant: "outline",
                      class: `${actionStyle} border-transparent shadow-none hover:bg-muted dark:border-input dark:bg-input/30 dark:hover:bg-input/50`
                    })
                  )
                  .disabled(pending)
                  .on("click", Message.DismissedDialog())
                  .children("Cancel"),
                h.button
                  .attr("type", "submit")
                  .class(buttonVariants({ class: `${actionStyle} shrink` }))
                  .disabled(pending || !!denial)
                  .children(pending ? "Creating organization…" : createLabel)
              )
          )
      )
  }
)

const view = Def.view((h, phase) => {
  const menuItem = h.props.triggerStyle === "menu-item"
  const eligibility = h.props.creationEligibility
  const showDenial = Phase.is("Closed")(phase) && eligibility?.allowed === false
  return h.div.class(showDenial && "grid gap-1", h.props.className).children(
    !h.props.hideTrigger &&
      h.button
        .attrs({
          type: "button",
          "aria-haspopup": "dialog",
          "aria-describedby": showDenial ? h.id("creation-denial") : undefined
        })
        .class(
          menuItem
            ? "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:outline-ring"
            : buttonVariants({
                size: "sm",
                class:
                  "w-fit rounded-[min(var(--radius-md),12px)] bg-clip-padding leading-5 text-[0.8rem] disabled:pointer-events-none disabled:opacity-50"
              })
        )
        .disabled(h.props.disabled === true || eligibility?.allowed === false)
        .on("click", Message.OpenedDialog())
        .children(menuItem && organizationIcon(h, "plus"), createLabel),
    showDenial &&
      h.p
        .id(h.id("creation-denial"))
        .class("text-xs text-muted-foreground")
        .children(creationDenialCopy[eligibility.code]),
    !Phase.is("Closed")(phase) && dialog(h, phase)
  )
})

export const CreateOrganizationDialog = Def.make({
  init,
  update,
  subscriptions: ({ model, props: current }) => [
    Phase.is("Editing")(model) &&
      !SlugCheck.is("Idle")(model.slugCheck) &&
      !canCheckSlug(current) &&
      Subscription.make(
        "slug-check-disabled",
        Stream.make(Message.HidSlugCheck())
      )
  ],
  view
})
