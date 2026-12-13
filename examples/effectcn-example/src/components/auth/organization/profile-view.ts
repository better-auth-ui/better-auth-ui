import { Redacted } from "effect"
import { buttonVariants } from "#ui/button"
import { inputVariants } from "#ui/input"
import { card, cardContent } from "../../ui/card"
import { logoControls, profileButtonClass } from "./logo-view"
import {
  Def,
  Message,
  Notice,
  Phase,
  type ProfileModel
} from "./profile-definition"

const title = "Organization profile"
const fieldInputClass =
  "h-8 rounded-[10px] px-2.5 text-base md:text-sm disabled:cursor-not-allowed disabled:opacity-50"
const fieldLabelClass = "text-sm leading-none font-medium"
const profileLabelClass = "text-sm leading-snug font-medium"
const profileInputSize = "h-8 px-2.5 py-1 text-base md:text-sm"
const profileInputFrame =
  "rounded-lg border border-input bg-transparent dark:bg-input/30"

const loading = Def.fragment((h) =>
  h.div
    .attrs({
      role: "status",
      "aria-label":
        h.props.mode === "logo"
          ? "Loading organization logo…"
          : "Loading organization profile…"
    })
    .class("grid gap-4")
    .children(
      h.props.logoEnabled !== false &&
        h.div.class("grid gap-1").children(
          h.p.class(fieldLabelClass).children("Logo"),
          h.div.class("flex items-center gap-4").children(
            h.span.class("size-12 animate-pulse rounded-full bg-muted"),
            h.button
              .attr("type", "button")
              .class(
                buttonVariants({
                  size: "sm",
                  variant: "secondary",
                  class: profileButtonClass
                })
              )
              .disabled(true)
              .children("Change logo")
          )
        ),
      h.props.mode === "profile" &&
        h.div.class("grid gap-4").children(
          h.div
            .class("grid gap-2")
            .children(
              h.p.class(profileLabelClass).children("Name"),
              h.span.class("h-8 w-full animate-pulse rounded-md bg-muted")
            ),
          !h.props.hideSlug &&
            h.div
              .class("grid gap-2")
              .children(
                h.p.class(profileLabelClass).children("Slug"),
                h.span.class("h-8 w-full animate-pulse rounded-md bg-muted")
              ),
          h.button
            .attr("type", "button")
            .class(
              buttonVariants({
                size: "sm",
                class: `w-fit ${profileButtonClass}`
              })
            )
            .disabled(true)
            .children("Save changes")
        )
    )
)

const unavailable = Def.fragment((h, signedOut: boolean) =>
  h.div.class("flex flex-wrap items-center gap-3").children(
    h.p
      .attr("role", "alert")
      .class("text-sm text-destructive")
      .children(
        signedOut
          ? "Sign in again to view the organization profile."
          : "Could not load the organization profile."
      ),
    !signedOut &&
      h.button
        .attr("type", "button")
        .class(buttonVariants({ size: "sm", variant: "outline" }))
        .on("click", Message.RetriedRead())
        .children("Try again")
  )
)

const slugField = Def.fragment(
  (
    h,
    {
      draftSlug,
      disabled,
      invalid
    }: {
      readonly draftSlug: string
      readonly disabled: boolean
      readonly invalid: boolean
    }
  ) =>
    h.div.class("grid gap-2").children(
      h.label
        .attr("for", h.id("slug"))
        .class(profileLabelClass)
        .children("Slug"),
      h.div
        // Only the frame paints the grouped control's fill, border, and ring.
        .class(
          `${profileInputFrame} flex h-8 w-full min-w-0 items-center transition-colors`,
          "has-[:disabled]:bg-input/50 has-[:disabled]:opacity-50 dark:has-[:disabled]:bg-input/80",
          "has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-3 has-[input:focus-visible]:ring-ring/50",
          "has-[input[aria-invalid=true]]:border-destructive has-[input[aria-invalid=true]]:ring-3 has-[input[aria-invalid=true]]:ring-destructive/20 dark:has-[input[aria-invalid=true]]:ring-destructive/40"
        )
        .children(
          h.input
            .id(h.id("slug"))
            .attrs({
              type: "text",
              name: "slug",
              spellcheck: "false",
              placeholder: "organization-slug",
              maxlength: "64",
              "aria-invalid": invalid ? "true" : undefined,
              "aria-describedby": invalid ? h.id("error") : undefined
            })
            .class(
              `${profileInputSize} w-full min-w-0 flex-1 rounded-none border-0 bg-transparent outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed`
            )
            .value(draftSlug)
            .disabled(disabled)
            .on("input", ({ value }) => Message.EditedSlug({ value }))
        )
    )
)

const profileFields = Def.fragment(
  (
    h,
    model: ProfileModel,
    { draft, profile }: typeof Phase.Type & { readonly _tag: "Ready" }
  ) => {
    const { canUpdate, billingCode } = Redacted.value(profile)
    const field = h.props.billingCodeField
    const disabled = model.operation !== null || !canUpdate
    const invalid = Notice.is("InvalidFields")(model.notice)
      ? model.notice
      : undefined
    const invalidSlug = invalid?.slug || Notice.is("SlugTaken")(model.notice)
    return h.form
      .attrs({
        "aria-label": title,
        "aria-busy": model.operation === "profile" ? "true" : "false",
        method: "post",
        novalidate: ""
      })
      .class("grid gap-4")
      .on("submit", Message.SubmittedProfile(), { preventDefault: "always" })
      .children(
        h.div.class("grid gap-2").children(
          h.label
            .attr("for", h.id("name"))
            .class(profileLabelClass)
            .children("Name"),
          h.input
            .id(h.id("name"))
            .attrs({
              type: "text",
              name: "name",
              autocomplete: "organization",
              placeholder: "Enter the organization name",
              maxlength: "100",
              required: "",
              "aria-invalid": invalid?.name ? "true" : undefined,
              "aria-describedby": invalid?.name ? h.id("error") : undefined
            })
            .class(
              profileInputSize,
              profileInputFrame,
              "w-full min-w-0 transition-colors outline-none placeholder:text-muted-foreground",
              "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
              "disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 dark:disabled:bg-input/80",
              "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"
            )
            .value(draft.name)
            .disabled(disabled)
            .on("input", ({ value }) => Message.EditedName({ value }))
        ),
        !h.props.hideSlug &&
          slugField(h, {
            draftSlug: draft.slug,
            disabled,
            invalid: invalidSlug
          }),
        field &&
          billingCode !== undefined &&
          h.div.class("grid gap-2").children(
            h.label
              .attr("for", h.id("billingCode"))
              .class(`${fieldLabelClass} wrap-anywhere`)
              .children(field.label),
            h.input
              .id(h.id("billingCode"))
              .attrs({
                name: "billingCode",
                type: "text",
                readonly: field.readOnly ? "" : undefined
              })
              .class(inputVariants({ class: fieldInputClass }))
              .value(draft.billingCode ?? "")
              .disabled(disabled)
              .on("input", ({ value }) => Message.EditedBillingCode({ value }))
          ),
        canUpdate &&
          h.button
            .attr("type", "submit")
            .class(
              buttonVariants({
                size: "sm",
                class: `mt-1 w-fit ${profileButtonClass}`
              })
            )
            .disabled(disabled)
            .children(
              model.operation === "profile" ? "Saving…" : "Save changes"
            )
      )
  }
)

const editorAlert = Def.fragment((h, text: string) =>
  h.p
    .id(h.id("error"))
    .attr("role", "alert")
    .class("text-sm text-destructive")
    .children(text)
)

const notice = Def.fragment((h, value: typeof Notice.Type) =>
  Notice.match(value, {
    Quiet: () => null,
    Failed: ({ text }) => editorAlert(h, text),
    InvalidFields: () =>
      editorAlert(
        h,
        h.props.hideSlug
          ? "Enter an organization name."
          : "Enter a name and a valid slug."
      ),
    SlugTaken: () => editorAlert(h, "That slug is already in use."),
    Saved: ({ operation }) => {
      const copy = {
        profile: "Organization updated successfully",
        upload: "Logo updated successfully",
        delete: "Logo deleted successfully"
      }
      return h.p
        .attr("role", "status")
        .class("text-sm text-muted-foreground")
        .children(copy[operation])
    }
  })
)

export const view = Def.view((h, model) => {
  const content = Phase.match(model.phase, {
    Loading: () => loading(h),
    Unavailable: ({ signedOut }) => unavailable(h, signedOut),
    Ready: (ready) =>
      [
        h.props.logoEnabled !== false &&
          logoControls(h, Redacted.value(ready.profile), model),
        h.props.mode === "profile" && profileFields(h, model, ready),
        notice(h, model.notice)
      ] as const
  })
  if (h.props.mode === "logo")
    return h.div.class("grid gap-3", h.props.className).children(content)
  return h.div.children(
    h.h2.class("mb-3 text-sm font-semibold").children(title),
    card(h)
      .class(h.props.className)
      .children(cardContent(h).class("grid gap-4").children(content))
  )
})
