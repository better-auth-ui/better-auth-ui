import { Redacted, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import {
  AddTeamMember,
  matchesCandidatePage,
  ReadTeamMemberCandidates,
  TeamMemberAddResult,
  TeamMemberCandidate,
  TeamMemberCandidatesResult,
  TeamMemberScope
} from "./team-member-add-commands"

const Cursor = Schema.NullOr(Schema.NonEmptyString)
const Page = UiSchema.TaggedEnum({
  Loading: { after: Cursor },
  Ready: { nextCursor: Cursor, full: Schema.Boolean },
  Denied: {},
  Unavailable: {}
})
const Action = UiSchema.TaggedEnum({
  Editing: {
    feedback: Schema.optionalKey(
      Schema.Literals(["added", "denied", "unavailable", "limit"])
    )
  },
  Pending: {},
  Unconfirmed: {}
})
const Message = UiSchema.TaggedEnum({
  Selected: { userId: Schema.String },
  More: {},
  Reload: {},
  PageSettled: { revision: Schema.Int, result: TeamMemberCandidatesResult },
  Dismissed: {},
  Submitted: {},
  Settled: { result: TeamMemberAddResult },
  FocusedPicker: {}
})
const Event = UiSchema.TaggedEnum({ Closed: {}, RequestedCatalogue: {} })

const Dialog = Html.component({
  name: "TeamMemberAddDialog",
  props: Schema.Struct({
    ...TeamMemberScope.fields,
    teamName: Schema.Redacted(Schema.String),
    allowed: Schema.Boolean
  }),
  model: Schema.Struct({
    revision: Schema.Int,
    page: Page,
    action: Action,
    candidates: Schema.Redacted(Schema.Array(TeamMemberCandidate)),
    draft: Schema.NullOr(Schema.Redacted(TeamMemberCandidate)),
    selectionCurrent: Schema.Boolean
  }),
  message: Message,
  events: Event,
  restore: false
})

const selectRef = Html.ref("TeamMemberCandidateSelect", "select")
const focusPicker = HtmlCommand.focus(selectRef, () => Message.FocusedPicker())
const clearCandidates = {
  candidates: Redacted.make([]),
  selectionCurrent: false
}
const loadingFirst = { ...clearCandidates, page: Page.Loading({ after: null }) }
const emptyEditing = Action.Editing({})
const copy = {
  denied: "You cannot add this organization member to the team.",
  unavailable: "Could not add the member. Try again.",
  limit: "You have reached the member limit for this team.",
  reopened: "The team was full. Select an eligible member again to add them.",
  unconfirmed:
    "Could not confirm the assignment. Check the refreshed candidates before trying again."
}

const mayReload = (page: typeof Page.Type) =>
  Page.is("Denied")(page) ||
  Page.is("Unavailable")(page) ||
  (Page.is("Ready")(page) && page.full)

function continuation(page: typeof Page.Type) {
  if (Page.is("Ready")(page)) return page.full ? null : page.nextCursor
  return Page.is("Loading")(page) ? page.after : null
}

function readPage(
  scope: typeof TeamMemberScope.Type,
  after: string | null,
  revision: number
) {
  return ReadTeamMemberCandidates.make({
    organizationId: scope.organizationId,
    teamId: scope.teamId,
    after
  }).pipe(Command.map((result) => Message.PageSettled({ revision, result })))
}

function candidateLabel(candidate: typeof TeamMemberCandidate.Type) {
  return `${candidate.label} (${candidate.userId})`
}

const candidateField = Dialog.fragment(
  (
    h,
    rows: readonly (typeof TeamMemberCandidate.Type)[],
    selected: string,
    disabled: boolean
  ) => {
    const counts = new Map<string, number>()
    for (const { label } of rows)
      counts.set(label, (counts.get(label) ?? 0) + 1)
    return h.div.class("grid gap-2").children(
      h.label
        .attr("for", h.id("member"))
        .class("text-sm font-medium")
        .children("Organization member"),
      h.select
        .id(h.id("member"))
        .ref(selectRef)
        .class(inputVariants())
        .attrs({ name: "userId", required: "" })
        .value(selected)
        .disabled(disabled)
        .on("change", ({ value }) => Message.Selected({ userId: value }))
        .children(
          h.option
            .attrs({ value: "", disabled: "" })
            .children("Select a member"),
          rows.map((row) =>
            h.option
              .key(row.userId)
              .attr("value", row.userId)
              .children(
                (counts.get(row.label) ?? 0) > 1
                  ? candidateLabel(row)
                  : row.label
              )
          )
        )
    )
  }
)

export const TeamMemberAddDialog = Dialog.make({
  init: ($) =>
    $.set({
      ...loadingFirst,
      revision: 0,
      action: emptyEditing,
      draft: null
    }).run(readPage($.props, null, 0)),
  update: {
    Dismissed: ($) =>
      Action.is("Pending")($.model.action) ? $ : $.emit(Event.Closed()),
    Selected: ($, { userId }) => {
      if (
        !$.props.allowed ||
        !Action.is("Editing")($.model.action) ||
        !Page.is("Ready")($.model.page) ||
        $.model.page.full
      )
        return $
      const candidate = Redacted.value($.model.candidates).find(
        (row) => row.userId === userId
      )
      return candidate
        ? $.evolve({
            draft: Redacted.make(candidate),
            selectionCurrent: true,
            action: emptyEditing
          })
        : $
    },
    More: ($) => {
      if (
        !$.props.allowed ||
        !Action.is("Editing")($.model.action) ||
        !Page.is("Ready")($.model.page) ||
        $.model.page.full
      )
        return $
      const after = $.model.page.nextCursor
      if (after === null) return $
      const revision = $.model.revision + 1
      return $.evolve({ revision, page: Page.Loading({ after }) }).run(
        readPage($.props, after, revision)
      )
    },
    Reload: ($) => {
      if (
        !$.props.allowed ||
        Action.is("Pending")($.model.action) ||
        !mayReload($.model.page)
      )
        return $
      const revision = $.model.revision + 1
      return $.evolve({ ...loadingFirst, revision }).run(
        readPage($.props, null, revision)
      )
    },
    PageSettled: ($, { revision, result }) => {
      if ($.model.revision !== revision || !Page.is("Loading")($.model.page))
        return $
      const { after } = $.model.page
      return TeamMemberCandidatesResult.match(result, {
        Denied: () => $.evolve({ ...clearCandidates, page: Page.Denied() }),
        Unavailable: () =>
          $.evolve({ ...clearCandidates, page: Page.Unavailable() }),
        Loaded: ({ page: value }) => {
          const page = Redacted.value(value)
          if (!matchesCandidatePage(page, $.props, after))
            return $.evolve({ ...clearCandidates, page: Page.Unavailable() })
          const before =
            after === null ? [] : Redacted.value($.model.candidates)
          const full = page.teamMemberLimitReached === true
          const next = $.evolve({
            candidates: Redacted.make([...before, ...page.candidates]),
            page: Page.Ready({ nextCursor: page.nextCursor, full }),
            selectionCurrent: !full && $.model.selectionCurrent
          })
          return !full && after !== null && page.nextCursor === null
            ? next.run(focusPicker)
            : next
        }
      })
    },
    Submitted: ($) => {
      const { action, draft, candidates, page, selectionCurrent } = $.model
      if (
        !$.props.allowed ||
        !Action.is("Editing")(action) ||
        !Page.is("Ready")(page) ||
        page.full ||
        !draft ||
        !selectionCurrent
      )
        return $
      const { userId } = Redacted.value(draft)
      if (!Redacted.value(candidates).some((row) => row.userId === userId))
        return $
      const { organizationId, teamId } = $.props
      return $.evolve({ action: Action.Pending() }).run(
        AddTeamMember.make({ organizationId, teamId, userId }).pipe(
          Command.map((result) => Message.Settled({ result }))
        )
      )
    },
    Settled: ($, { result }) => {
      const { action, draft } = $.model
      if (!Action.is("Pending")(action) || draft === null) return $
      const revision = $.model.revision + 1
      const recheck = readPage($.props, null, revision)
      const uncertain = () =>
        $.evolve({ ...loadingFirst, revision, action: Action.Unconfirmed() })
          .run(recheck)
          .emit(Event.RequestedCatalogue())
      return TeamMemberAddResult.match(result, {
        Denied: () =>
          $.evolve({
            ...loadingFirst,
            revision,
            action: Action.Editing({ feedback: "denied" })
          })
            .run(recheck)
            .emit(Event.RequestedCatalogue()),
        Unavailable: () =>
          $.evolve({ action: Action.Editing({ feedback: "unavailable" }) }),
        LimitReached: () =>
          $.evolve({
            ...loadingFirst,
            revision,
            action: Action.Editing({ feedback: "limit" })
          }).run(recheck),
        Unconfirmed: uncertain,
        Added: ({ receipt }) => {
          const { organizationId, teamId, userId } = Redacted.value(receipt)
          if (
            organizationId !== $.props.organizationId ||
            teamId !== $.props.teamId ||
            userId !== Redacted.value(draft).userId
          )
            return uncertain()
          return $.evolve({
            ...loadingFirst,
            revision,
            action: Action.Editing({ feedback: "added" }),
            draft: null
          })
            .run(recheck)
            .emit(Event.RequestedCatalogue())
        }
      })
    },
    FocusedPicker: ($) => $
  },
  view: (h, { page, action, candidates, draft, selectionCurrent }) => {
    const rows = Redacted.value(candidates)
    const selected = draft && Redacted.value(draft)
    const editable = Action.is("Editing")(action)
    const pending = Action.is("Pending")(action)
    const ready = Page.is("Ready")(page)
    const full = ready && page.full
    const feedback = editable ? action.feedback : undefined
    const editingError =
      feedback && feedback !== "added" && feedback !== "limit"
        ? copy[feedback]
        : undefined
    const capacityMessage =
      feedback === "limit" && ready && !full ? copy.reopened : copy.limit
    const error = Action.is("Unconfirmed")(action)
      ? copy.unconfirmed
      : editingError
    const capacityNotice = full || feedback === "limit"
    const canPick =
      ready && !full && h.props.allowed && editable && rows.length > 0
    const canSubmit =
      canPick &&
      selectionCurrent &&
      !!selected &&
      rows.some((row) => row.userId === selected.userId)
    const cursor = continuation(page)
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
          .class("flex min-w-0 flex-col gap-4")
          .attrs({
            "aria-labelledby": h.id("title"),
            novalidate: "",
            "aria-busy": pending ? "true" : undefined
          })
          .on("submit", Message.Submitted(), { preventDefault: "always" })
          .children(
            h.div.class("flex flex-col gap-1").children(
              h.h2
                .id(h.id("title"))
                .class("text-base font-medium")
                .children("Add team member"),
              h.p
                .id(h.id("description"))
                .class("text-sm text-muted-foreground wrap-anywhere")
                .children(
                  "Choose an existing organization member to add to ",
                  h.strong
                    .class("font-medium text-foreground")
                    .children(Redacted.value(h.props.teamName)),
                  "."
                )
            ),
            candidateField(
              h,
              rows,
              selectionCurrent && selected ? selected.userId : "",
              !canPick
            ),
            selected &&
              !selectionCurrent &&
              h.p
                .class("text-sm wrap-anywhere")
                .children(`Selected member: ${candidateLabel(selected)}`),
            Page.is("Loading")(page) &&
              h.p
                .attr("role", "status")
                .class("text-sm text-muted-foreground")
                .children("Loading eligible members…"),
            Page.is("Denied")(page) &&
              h.p
                .attr("role", "alert")
                .class("text-sm")
                .children("You do not have access to eligible members."),
            Page.is("Unavailable")(page) &&
              h.p
                .attr("role", "alert")
                .class("text-sm")
                .children("Could not load eligible members."),
            ready &&
              !full &&
              rows.length === 0 &&
              h.p
                .attr("role", "status")
                .class("text-sm text-muted-foreground")
                .children("No eligible members."),
            feedback === "added" &&
              h.p
                .attr("role", "status")
                .class("text-sm")
                .children("Member added."),
            capacityNotice &&
              h.p
                .attr("role", "alert")
                .class("text-sm text-destructive")
                .children(capacityMessage),
            error &&
              h.p
                .attr("role", "alert")
                .class("text-sm text-destructive")
                .children(error),
            cursor !== null &&
              editable &&
              h.button
                .attrs({
                  type: "button",
                  "aria-disabled": ready && h.props.allowed ? undefined : "true"
                })
                .class(
                  buttonVariants({ size: "sm", variant: "outline" }),
                  "self-start aria-disabled:opacity-50"
                )
                .on("click", Message.More())
                .children("Load more members"),
            mayReload(page) &&
              h.props.allowed &&
              !pending &&
              h.button
                .attr("type", "button")
                .class(
                  buttonVariants({ size: "sm", variant: "outline" }),
                  "self-start"
                )
                .on("click", Message.Reload())
                .children("Refresh candidates"),
            h.div.class("flex flex-wrap justify-end gap-2").children(
              h.button
                .attrs({ type: "button", autofocus: "" })
                .class(buttonVariants({ variant: "outline" }))
                .disabled(pending)
                .on("click", Message.Dismissed())
                .children("Cancel"),
              h.button
                .attr("type", "submit")
                .class(buttonVariants())
                .disabled(!canSubmit)
                .children("Add member")
            )
          )
      )
  }
})
