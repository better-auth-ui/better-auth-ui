import { Redacted } from "effect"
import { Command } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { evolve } from "effect/ui/UiStruct"
import { logoPicker } from "./logo-view"
import {
  CleanupOrganizationLogo,
  LogoPreparation,
  PrepareOrganizationLogo
} from "./logo-upload"
import {
  OrganizationProfileEvent,
  ProfileResult,
  ReadOrganizationProfile,
  SetOrganizationLogo,
  UpdateOrganizationProfile
} from "./profile-commands"
import {
  Def,
  Message,
  type Mutation,
  Notice,
  Phase,
  type ProfileModel
} from "./profile-definition"
import { view } from "./profile-view"

const read = (organizationId: string) =>
  ReadOrganizationProfile.make({ organizationId }).pipe(
    Command.map((result) => Message.SettledRead({ result }))
  )
const settled = (result: typeof ProfileResult.Type) =>
  Message.SettledMutation({ result })
const showPicker = HtmlCommand.showPicker(logoPicker, Message.SettledLogoPicker)
const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const sanitizeSlug = (slug: string) =>
  slug.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-")

const init = Def.init(($) =>
  $.set({
    phase: Phase.Loading(),
    operation: null,
    pendingBillingCode: null,
    notice: Notice.Quiet(),
    logoMenuOpen: false,
    pickerRevision: 0
  }).run(read($.props.organizationId))
)

const ready = (profile: Parameters<typeof Phase.Ready>[0]["profile"]) => {
  const { name, billingCode } = Redacted.value(profile)
  return Phase.Ready({
    profile,
    draft: { name, slug: "", ...(billingCode !== undefined && { billingCode }) }
  })
}

const canEdit = (model: ProfileModel) =>
  model.operation === null &&
  Phase.is("Ready")(model.phase) &&
  Redacted.value(model.phase.profile).canUpdate

const failure = (
  result: typeof ProfileResult.Type,
  operation: typeof Mutation.Type
) => {
  if (ProfileResult.is("SignedOut")(result))
    return "Sign in again to update the organization."
  if (ProfileResult.is("Forbidden")(result))
    return "You do not have permission to update this organization."
  if (ProfileResult.is("InvalidInput")(result)) {
    return operation === "upload"
      ? "Choose a supported raster image that can fit as a logo."
      : "Enter a name and a valid slug."
  }
  if (operation === "upload") return "Could not upload the logo. Try again."
  if (operation === "delete") return "Could not delete the logo. Try again."
  return "Could not update the organization. Try again."
}

const update = Def.update({
  RetriedRead: ($) =>
    Phase.is("Unavailable")($.model.phase)
      ? $.evolve({ phase: Phase.Loading() }).run(read($.props.organizationId))
      : $,

  SettledRead: ($, { result }) => {
    if (!Phase.is("Loading")($.model.phase)) return $
    const phase =
      ProfileResult.is("Confirmed")(result) &&
      Redacted.value(result.profile).id === $.props.organizationId
        ? ready(result.profile)
        : Phase.Unavailable({
            signedOut: ProfileResult.is("SignedOut")(result)
          })
    return $.evolve({ phase })
  },

  EditedName: ($, { value }) => {
    const { phase } = $.model
    if (!canEdit($.model) || !Phase.is("Ready")(phase)) return $
    return $.evolve({
      phase: evolve(phase, { draft: evolve(phase.draft, { name: value }) }),
      notice: Notice.Quiet()
    })
  },

  EditedSlug: ($, { value }) => {
    const { phase } = $.model
    if (!canEdit($.model) || !Phase.is("Ready")(phase) || $.props.hideSlug)
      return $
    return $.evolve({
      phase: evolve(phase, {
        draft: evolve(phase.draft, { slug: sanitizeSlug(value) })
      }),
      notice: Notice.Quiet()
    })
  },

  EditedBillingCode: ($, { value }) => {
    const { phase } = $.model
    const field = $.props.billingCodeField
    if (
      !canEdit($.model) ||
      !Phase.is("Ready")(phase) ||
      $.props.mode !== "profile" ||
      !field ||
      field.readOnly ||
      Redacted.value(phase.profile).billingCode === undefined
    )
      return $
    return $.evolve({
      phase: evolve(phase, {
        draft: evolve(phase.draft, { billingCode: value === "" ? null : value })
      }),
      notice: Notice.Quiet()
    })
  },

  SubmittedProfile: ($) => {
    const { phase } = $.model
    if (
      !canEdit($.model) ||
      !Phase.is("Ready")(phase) ||
      $.props.mode !== "profile"
    )
      return $
    const name = phase.draft.name.trim()
    const replacingSlug = !$.props.hideSlug && phase.draft.slug !== ""
    const slug = phase.draft.slug.replaceAll(/^-+|-+$/gu, "")
    const invalidName = !name || name.length > 100
    const invalidSlug =
      replacingSlug && (slug.length > 64 || !validSlug.test(slug))
    if (invalidName || invalidSlug)
      return $.evolve({
        notice: Notice.InvalidFields({ name: invalidName, slug: invalidSlug })
      })
    const field = $.props.billingCodeField
    const confirmedCode = Redacted.value(phase.profile).billingCode
    const { billingCode } = phase.draft
    const changedBillingCode =
      field &&
      !field.readOnly &&
      confirmedCode !== undefined &&
      billingCode !== undefined &&
      billingCode !== confirmedCode
    return $.evolve({
      operation: "profile",
      pendingBillingCode: changedBillingCode ? { value: billingCode } : null,
      notice: Notice.Quiet(),
      logoMenuOpen: false
    }).run(
      UpdateOrganizationProfile.make({
        organizationId: $.props.organizationId,
        name,
        ...(replacingSlug && { slug }),
        ...(changedBillingCode && { billingCode })
      }).pipe(Command.map((result) => settled(result)))
    )
  },

  OpenedLogoMenu: ($) =>
    canEdit($.model) ? $.evolve({ logoMenuOpen: true }) : $,

  DismissedLogoMenu: ($) => $.evolve({ logoMenuOpen: false }),

  RequestedLogoPicker: ($) =>
    canEdit($.model) ? $.evolve({ logoMenuOpen: false }).run(showPicker) : $,

  SettledLogoPicker: ($, { opened }) =>
    opened
      ? $
      : $.evolve({
          notice: Notice.Failed({
            text: "Could not open the logo file picker."
          })
        }),

  SelectedLogo: ($, { file }) => {
    if (!canEdit($.model)) return $
    const { logo } = $.props
    return $.evolve({
      operation: "upload",
      notice: Notice.Quiet(),
      logoMenuOpen: false,
      pickerRevision: $.model.pickerRevision + 1
    }).run(
      PrepareOrganizationLogo.make({
        file,
        ...(logo === undefined ? {} : { logo: Redacted.make(logo) })
      }).pipe(
        Command.map((result) => Message.SettledLogoPreparation({ result }))
      )
    )
  },

  SettledLogoPreparation: ($, { result }) => {
    if ($.model.operation !== "upload") return $
    if (LogoPreparation.is("Rejected")(result))
      return $.evolve({
        operation: null,
        notice: Notice.Failed({
          text: failure(ProfileResult.InvalidInput(), "upload")
        })
      })
    return $.run(
      SetOrganizationLogo.make({
        organizationId: $.props.organizationId,
        logo: result.logo
      }).pipe(Command.map((outcome) => settled(outcome)))
    )
  },

  DeletedLogo: ($) => {
    const { phase } = $.model
    if (
      !canEdit($.model) ||
      !Phase.is("Ready")(phase) ||
      !Redacted.value(phase.profile).logo
    )
      return $
    return $.evolve({
      operation: "delete",
      notice: Notice.Quiet(),
      logoMenuOpen: false
    }).run(
      SetOrganizationLogo.make({
        organizationId: $.props.organizationId,
        logo: null
      }).pipe(Command.map((result) => settled(result)))
    )
  },

  SettledMutation: ($, { result }) => {
    const { operation, phase, pendingBillingCode } = $.model
    if (
      operation === null ||
      operation === "cleanup" ||
      !Phase.is("Ready")(phase)
    )
      return $
    const remove = $.props.logo?.delete
    if (
      !ProfileResult.is("Confirmed")(result) ||
      Redacted.value(result.profile).id !== $.props.organizationId ||
      (operation === "delete" &&
        remove !== undefined &&
        Redacted.value(result.profile).logo !== null) ||
      (pendingBillingCode !== null &&
        Redacted.value(result.profile).billingCode !== pendingBillingCode.value)
    ) {
      const nextPhase = ProfileResult.is("Forbidden")(result)
        ? evolve(phase, {
            profile: Redacted.make(
              evolve(Redacted.value(phase.profile), { canUpdate: false })
            )
          })
        : phase
      return $.evolve({
        phase: nextPhase,
        operation: null,
        pendingBillingCode: null,
        notice:
          ProfileResult.is("SlugTaken")(result) && !$.props.hideSlug
            ? Notice.SlugTaken()
            : Notice.Failed({ text: failure(result, operation) })
      })
    }
    const next = ready(result.profile)
    const confirmedBefore = Redacted.value(phase.profile)
    const retainedCode =
      phase.draft.billingCode === confirmedBefore.billingCode
        ? next.draft.billingCode
        : phase.draft.billingCode
    const nextPhase =
      operation === "profile"
        ? next
        : evolve(next, {
            draft: {
              name:
                phase.draft.name === confirmedBefore.name
                  ? next.draft.name
                  : phase.draft.name,
              slug: phase.draft.slug,
              ...(retainedCode !== undefined && { billingCode: retainedCode })
            }
          })
    const clearNotConfirmed =
      operation === "delete" && Redacted.value(result.profile).logo !== null
    const cleanup =
      operation === "delete" &&
      !clearNotConfirmed &&
      remove !== undefined &&
      confirmedBefore.logo !== null
        ? CleanupOrganizationLogo.make({
            previousLogo: Redacted.make(confirmedBefore.logo),
            remove: Redacted.make(remove)
          }).pipe(
            Command.map((cleaned) => Message.SettledLogoCleanup({ cleaned }))
          )
        : undefined
    const notice = clearNotConfirmed
      ? Notice.Failed({ text: failure(result, operation) })
      : Notice.Saved({ operation })
    const updated = $.evolve({
      phase: nextPhase,
      operation: cleanup === undefined ? null : "cleanup",
      pendingBillingCode: null,
      notice: cleanup === undefined ? notice : Notice.Quiet()
    }).emit(
      OrganizationProfileEvent.ProfileChanged({ profile: result.profile })
    )
    return cleanup === undefined ? updated : updated.run(cleanup)
  },

  SettledLogoCleanup: ($, { cleaned }) =>
    $.model.operation === "cleanup"
      ? $.evolve({
          operation: null,
          notice: cleaned
            ? Notice.Saved({ operation: "delete" })
            : Notice.Failed({ text: "Logo cleared, but cleanup failed." })
        })
      : $
})

export const OrganizationProfileEditor = Def.make({ init, update, view })
