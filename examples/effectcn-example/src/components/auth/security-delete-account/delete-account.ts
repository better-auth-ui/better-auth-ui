import { Effect, Option, Schema } from "effect"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { buttonVariants } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import { icon, smallAction } from "../settings/security/presentation"
import { deleteBinding, DeleteOptions } from "../delete-user-plugin"
import { CaptureDelete, DeleteProgress } from "./delete-form"

const Props = Schema.Struct({ className: Schema.optionalKey(Schema.String) })
export type DeleteAccountProps = typeof Props.Type

const Presentation = Schema.Struct({
  ...DeleteOptions.fields,
  dangerZone: Schema.String,
  password: Schema.String,
  passwordPlaceholder: Schema.String,
  showPassword: Schema.String,
  cancel: Schema.String,
  reauthenticationTitle: Schema.String,
  reauthenticationDescription: Schema.String,
  generic: Schema.String
})

const ReadPresentation = Command.make("DeletePresentation", {}, () =>
  deleteBinding.pipe(
    Effect.map(
      Option.match({
        onNone: () => null,
        onSome: ({ options, localization: { auth, settings, errors } }) => ({
          ...options,
          dangerZone: settings.dangerZone,
          password: auth.password,
          passwordPlaceholder: auth.passwordPlaceholder,
          showPassword: auth.showPassword,
          cancel: settings.cancel,
          reauthenticationTitle: settings.reauthenticationTitle,
          reauthenticationDescription: settings.reauthenticationDescription,
          generic: errors.generic
        })
      })
    )
  )
)

const dialogStyle =
  "fixed inset-0 m-auto w-[min(28rem,calc(100%-2rem))] rounded-xl border bg-card p-5 text-card-foreground shadow-xl backdrop:bg-black/50"
const dialogFooter = "flex flex-wrap justify-end gap-2"

const CredentialRead = UiSchema.TaggedEnum({
  Available: { needsPassword: Schema.Boolean },
  Unavailable: {},
  SignedOut: {}
})
const Phase = UiSchema.TaggedEnum({
  Loading: {},
  Unavailable: {},
  Ready: { needsPassword: Schema.Boolean },
  Confirming: { needsPassword: Schema.Boolean, error: Schema.Boolean },
  Deleting: { needsPassword: Schema.Boolean },
  ReauthenticationRequired: {},
  SignedOut: {},
  VerificationSent: {},
  Deleted: {}
})
const Message = UiSchema.TaggedEnum({
  SettledCredentialStatus: { result: CredentialRead },
  RetriedCredentialStatus: {},
  OpenedConfirmation: {},
  DismissedDialog: {},
  ProgressedDeletion: { progress: DeleteProgress },
  RequestedReauthentication: {}
})
export const DangerZoneEvent = UiSchema.TaggedEnum({
  AccountDeleted: {},
  ReauthenticationRequested: {}
})
const Def = Html.component({
  name: "ConfiguredDeleteAccount",
  props: Schema.Struct({ ...Props.fields, ...Presentation.fields }),
  model: Phase,
  message: Message,
  events: DangerZoneEvent,
  restore: false
})

const ReadCredentialStatus = Command.make(
  "ReadDeleteAccountCredentialStatus",
  { args: {} },
  () =>
    deleteBinding.pipe(
      Effect.flatMap((maybeBinding) =>
        Effect.tryPromise({
          try: async (signal) => {
            const { transport, options } = Option.getOrThrow(maybeBinding)
            const result = await transport.read(
              signal,
              options.sendDeleteAccountVerification
            )
            return result === "signed-out"
              ? CredentialRead.SignedOut()
              : CredentialRead.Available({ needsPassword: result })
          },
          catch: () => undefined
        })
      ),
      Effect.orElseSucceed(CredentialRead.Unavailable)
    )
)
const readCredentialStatus = ReadCredentialStatus.make().pipe(
  Command.map((result) => Message.SettledCredentialStatus({ result }))
)
const init = Def.init(($) => $.set(Phase.Loading()).run(readCredentialStatus))
const update = Def.update({
  SettledCredentialStatus: ($, { result }) =>
    CredentialRead.match(result, {
      Available: ({ needsPassword }) => $.set(Phase.Ready({ needsPassword })),
      Unavailable: () => $.set(Phase.Unavailable()),
      SignedOut: () => $.set(Phase.SignedOut())
    }),
  RetriedCredentialStatus: ($) =>
    Phase.is("Unavailable")($.model)
      ? $.set(Phase.Loading()).run(readCredentialStatus)
      : $,
  OpenedConfirmation: ($) =>
    Phase.is("Ready")($.model)
      ? $.set(
          Phase.Confirming({
            needsPassword: $.model.needsPassword,
            error: false
          })
        )
      : $,
  DismissedDialog: ($) => {
    if (Phase.is("Confirming")($.model)) {
      return $.set(Phase.Ready({ needsPassword: $.model.needsPassword }))
    }
    return Phase.is("ReauthenticationRequired")($.model)
      ? $.set(Phase.SignedOut())
      : $
  },
  ProgressedDeletion: ($, { progress }) => {
    if (progress === "started" && Phase.is("Confirming")($.model)) {
      return $.set(Phase.Deleting({ needsPassword: $.model.needsPassword }))
    }
    if (!Phase.is("Deleting")($.model)) return $
    if (progress === "failed") {
      return $.set(
        Phase.Confirming({
          needsPassword: $.model.needsPassword,
          error: true
        })
      )
    }
    if (progress === "verification-sent") return $.set(Phase.VerificationSent())
    if (progress === "deleted") {
      return $.set(Phase.Deleted()).emit(DangerZoneEvent.AccountDeleted())
    }
    return progress === "reauthentication-required"
      ? $.set(Phase.ReauthenticationRequired())
      : $
  },
  RequestedReauthentication: ($) =>
    Phase.is("SignedOut")($.model) ||
    Phase.is("ReauthenticationRequired")($.model)
      ? $.set(Phase.SignedOut()).emit(
          DangerZoneEvent.ReauthenticationRequested()
        )
      : $
})

const cancel = Def.fragment((h, pending: boolean) =>
  h.button
    .attr("type", "button")
    .class(buttonVariants({ variant: "outline" }))
    .disabled(pending)
    .on("click", Message.DismissedDialog())
    .children(h.props.cancel)
)

const passwordField = Def.fragment((h, pending: boolean) =>
  h.div.class("grid gap-2").children(
    h.label
      .attr("for", h.id("password"))
      .class("text-sm font-medium")
      .children(h.props.password),
    h.div.class("relative flex items-center").children(
      h.input
        .id(h.id("password"))
        .class(
          "w-full min-w-0 rounded-md border border-input bg-background py-2 pr-10 pl-3 text-sm"
        )
        .attr("type", "password")
        .attr("autocomplete", "current-password")
        .attr("spellcheck", "false")
        .attr("autocorrect", "off")
        .attr("autocapitalize", "none")
        .attr("placeholder", h.props.passwordPlaceholder)
        .attr("data-current-password", "")
        .attr("maxlength", "1024")
        .attr("required", "")
        .disabled(pending),
      h.button
        .attr("type", "button")
        .class(
          buttonVariants({ variant: "ghost", size: "icon-sm" }),
          "absolute right-1 group"
        )
        .attr("data-toggle-password", "")
        .attr("title", h.props.showPassword)
        .attr("aria-label", h.props.showPassword)
        .disabled(pending)
        .children(
          h.span.class("group-data-[visible]:hidden").children(icon(h, "eye")),
          h.span
            .class("hidden group-data-[visible]:block")
            .children(icon(h, "eyeOff"))
        )
    )
  )
)

const confirmation = Def.fragment((h, phase: typeof Phase.Type) => {
  if (!Phase.is("Confirming")(phase) && !Phase.is("Deleting")(phase))
    return undefined
  const pending = Phase.is("Deleting")(phase)
  return h.dialog
    .modal(true)
    .class(dialogStyle)
    .attr("role", "alertdialog")
    .attr("aria-labelledby", h.id("confirm-title"))
    .attr("aria-describedby", h.id("warning"))
    .on("cancel", Message.DismissedDialog(), { preventDefault: "always" })
    .children(
      h.form
        .attr("method", "dialog")
        .class("grid gap-4")
        .onMount(
          CaptureDelete({ needsPassword: phase.needsPassword }).pipe(
            Mount.map((progress) => Message.ProgressedDeletion({ progress }))
          )
        )
        .children(
          h.span
            .attr("aria-hidden", "true")
            .class(
              "grid size-10 place-items-center rounded-md bg-destructive/10 text-destructive"
            )
            .children(
              h.svg
                .attrs({
                  viewBox: "0 0 24 24",
                  fill: "none",
                  stroke: "currentColor",
                  "stroke-width": "2",
                  "stroke-linecap": "round",
                  "stroke-linejoin": "round"
                })
                .class("size-5")
                .children(h.path.attr("d", "M12 3 2 21h20L12 3Zm0 6v4m0 4h.01"))
            ),
          h.h3
            .id(h.id("confirm-title"))
            .class("font-semibold")
            .children(h.props.localization.deleteAccount),
          h.p
            .id(h.id("warning"))
            .class("text-sm text-muted-foreground")
            .children(h.props.localization.deleteAccountDescription),
          phase.needsPassword && passwordField(h, pending),
          Phase.is("Confirming")(phase) &&
            phase.error &&
            h.p
              .attr("role", "alert")
              .class("text-sm text-destructive")
              .children(h.props.generic),
          h.div.class(dialogFooter).children(
            cancel(h, pending),
            h.button
              .attr("type", "submit")
              .disabled(pending)
              .class(buttonVariants({ variant: "destructive" }))
              .attr("aria-busy", pending ? "true" : "false")
              .children(h.props.localization.deleteAccount)
          )
        )
    )
})

const reauthenticate = Def.fragment((h) =>
  h.button
    .attr("type", "button")
    .class(buttonVariants())
    .on("click", Message.RequestedReauthentication())
    .children(h.props.reauthenticationTitle)
)

const reauthentication = Def.fragment((h) =>
  h.dialog
    .modal(true)
    .class(dialogStyle, "grid gap-4")
    .attr("role", "alertdialog")
    .attr("aria-labelledby", h.id("reauth-title"))
    .attr("aria-describedby", h.id("reauth-description"))
    .on("cancel", Message.DismissedDialog(), { preventDefault: "always" })
    .children(
      h.h3
        .id(h.id("reauth-title"))
        .class("font-semibold")
        .children(h.props.reauthenticationTitle),
      h.p
        .id(h.id("reauth-description"))
        .class("text-sm text-muted-foreground")
        .children(h.props.reauthenticationDescription),
      h.div.class(dialogFooter).children(cancel(h, false), reauthenticate(h))
    )
)

const view = Def.view((h, phase) =>
  h.div.class("grid min-w-0 gap-3").children(
    card(h)
      .class("border-destructive", h.props.className)
      .children(
        cardContent(h)
          .class(
            "flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between"
          )
          .children(
            h.div
              .class("grid gap-0.5")
              .children(
                h.p
                  .class("text-sm/tight font-medium")
                  .children(h.props.localization.deleteAccount),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(h.props.localization.deleteAccountDescription)
              ),
            h.button
              .attr("type", "button")
              .class(
                buttonVariants({
                  variant: "destructive",
                  size: "sm",
                  class: `${smallAction} bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-3 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40`
                })
              )
              .disabled(!Phase.is("Ready")(phase))
              .on("click", Message.OpenedConfirmation())
              .children(h.props.localization.deleteAccount)
          )
      ),
    Phase.is("Loading")(phase) &&
      h.p.attr("role", "status").children("Checking account sign-in methods…"),
    Phase.is("Unavailable")(phase) &&
      h.div.class("flex items-center gap-2").children(
        h.p
          .attr("role", "alert")
          .children("Could not check account sign-in methods."),
        h.button
          .attr("type", "button")
          .class(buttonVariants({ variant: "outline", size: "sm" }))
          .on("click", Message.RetriedCredentialStatus())
          .children("Try again")
      ),
    Phase.is("SignedOut")(phase) && h.div.children(reauthenticate(h)),
    Phase.is("VerificationSent")(phase) &&
      h.p
        .attr("role", "status")
        .children(h.props.localization.deleteUserVerificationSent),
    Phase.is("Deleted")(phase) &&
      h.p
        .attr("role", "status")
        .children(h.props.localization.deleteUserSuccess),
    confirmation(h, phase),
    Phase.is("ReauthenticationRequired")(phase) && reauthentication(h)
  )
)

const ConfiguredDeleteAccount = Def.make({ init, update, view })

const Resolved = UiSchema.TaggedEnum({
  AccountDeleted: {},
  ReauthenticationRequested: {},
  Resolved: { presentation: Schema.NullOr(Presentation) }
})

export function makeDeleteCard(withHeading: boolean) {
  return Html.component({
    name: withHeading ? "DangerZone" : "DeleteAccount",
    props: Props,
    model: Schema.NullOr(Presentation),
    message: Resolved,
    events: DangerZoneEvent,
    restore: false
  }).make({
    init: ($) =>
      $.set(null).run(
        ReadPresentation.make().pipe(
          Command.map((presentation) => Resolved.Resolved({ presentation }))
        )
      ),
    update: {
      AccountDeleted: ($) => $.emit(DangerZoneEvent.AccountDeleted()),
      ReauthenticationRequested: ($) =>
        $.emit(DangerZoneEvent.ReauthenticationRequested()),
      Resolved: ($, { presentation }) => $.set(presentation)
    },
    view: (h, presentation) => {
      if (!presentation) return h.div.attr("hidden", "")
      const account = ConfiguredDeleteAccount(h, {
        props: { ...presentation, ...(!withHeading && h.props) },
        onEmit: {
          AccountDeleted: () => Resolved.AccountDeleted(),
          ReauthenticationRequested: () => Resolved.ReauthenticationRequested()
        }
      })
      if (!withHeading) return account
      return h.section
        .attr("aria-labelledby", h.id("title"))
        .class("flex w-full flex-col gap-3", h.props.className)
        .children(
          h.h2
            .id(h.id("title"))
            .class("text-sm font-semibold text-destructive")
            .children(presentation.dangerZone),
          account
        )
    }
  })
}

export const DeleteAccount = makeDeleteCard(false)
