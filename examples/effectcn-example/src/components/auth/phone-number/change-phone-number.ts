import { createPhoneNumberValue } from "@better-auth-ui/core/plugins/phone-number"
import {
  AuthSettings,
  type PhoneNumberOptions,
  readPhoneNumberOptions,
  ReadAccountPhone,
  SendAccountPhoneOtp,
  VerifyAccountPhone,
  RemoveAccountPhone
} from "@better-auth-ui/effect-ui"
import { Effect, Match, Option, Redacted } from "effect"
import { Command } from "effect/ui"
import {
  ChangePhoneNumberMessage as Message,
  Def,
  Phase,
  validCode
} from "./change-phone-number-definition"
import { changePhoneNumberView } from "./change-phone-number-view"

export { ChangePhoneNumberMessage } from "./change-phone-number-definition"

function readPhone() {
  return ReadAccountPhone.make({}).pipe(
    Command.map((state) => Message.Loaded({ state }))
  )
}
function makeChangePhoneNumber(
  options: PhoneNumberOptions,
  errors: AuthSettings["Service"]["localization"]["errors"]
) {
  const labels = options.localization
  const draftFor = (number: Redacted.Redacted | null) =>
    Redacted.make(
      createPhoneNumberValue(
        number ? Redacted.value(number) : "",
        options.defaultCountry,
        options.adapter
      )
    )
  return Def.make({
    init: ($) =>
      $.set({ phase: Phase.Loading(), error: "", status: "" }).run(readPhone()),
    update: {
      Loaded: ($, { state }) => {
        if (!Phase.is("Loading")($.model.phase)) return $
        return Match.value(state).pipe(
          Match.tagsExhaustive({
            Ready: ({ ownerId, phoneNumber }) =>
              $.evolve({
                phase: Phase.Editing({
                  ownerId,
                  current: phoneNumber,
                  draft: draftFor(phoneNumber)
                })
              }),
            SignedOut: () =>
              $.evolve({
                phase: Phase.SignedOut(),
                error: errors.sessionExpired,
                status: ""
              }),
            Unavailable: () =>
              $.evolve({
                phase: Phase.Unavailable(),
                error: errors.generic,
                status: ""
              })
          })
        )
      },
      RetriedRead: ($) =>
        Phase.is("Unavailable")($.model.phase)
          ? $.evolve({ phase: Phase.Loading(), error: "" }).run(readPhone())
          : $,
      EditedPhone: ($, { draft }) => {
        const p = $.model.phase
        return Phase.is("Editing")(p)
          ? $.evolve({
              phase: Phase.Editing({
                ownerId: p.ownerId,
                current: p.current,
                draft
              }),
              error: "",
              status: ""
            })
          : $
      },
      EditedCode: ($, { code }) => {
        const p = $.model.phase
        return Phase.is("Challenge")(p)
          ? $.evolve({
              phase: Phase.Challenge({
                ownerId: p.ownerId,
                current: p.current,
                draft: p.draft,
                code
              }),
              error: ""
            })
          : $
      },
      Submitted: ($) => {
        const p = $.model.phase
        if (!Phase.is("Editing")(p) && !Phase.is("Challenge")(p)) return $
        const value = Redacted.value(p.draft)
        if (!value.isValid || !value.e164)
          return $.evolve({ error: labels.invalidPhoneNumber, status: "" })
        const { ownerId, current, draft } = p
        const args = { ownerId, phoneNumber: Redacted.make(value.e164) }
        if (Phase.is("Editing")(p))
          return $.evolve({
            phase: Phase.Sending({ ownerId, current, draft }),
            error: "",
            status: ""
          }).run(
            SendAccountPhoneOtp.make(args).pipe(
              Command.map((outcome) => Message.SettledSend({ outcome }))
            )
          )
        if (!validCode(Redacted.value(p.code), options.otpLength))
          return $.evolve({
            error: labels.codeLengthMismatch.replace(
              "{{length}}",
              String(options.otpLength)
            )
          })
        return $.evolve({
          phase: Phase.Verifying({ ownerId, current, draft }),
          error: ""
        }).run(
          VerifyAccountPhone.make({ ...args, code: p.code }).pipe(
            Command.map((outcome) => Message.SettledVerify({ outcome }))
          )
        )
      },
      SettledSend: ($, { outcome }) => {
        const p = $.model.phase
        if (!Phase.is("Sending")(p)) return $
        const { ownerId, current, draft } = p
        if (outcome === "signed-out")
          return $.evolve({
            phase: Phase.SignedOut(),
            error: errors.sessionExpired
          })
        if (outcome === "unavailable")
          return $.evolve({
            phase: Phase.Loading(),
            error: errors.generic
          }).run(readPhone())
        if (outcome === "rejected")
          return $.evolve({
            phase: Phase.Editing({ ownerId, current, draft }),
            error: errors.generic
          })
        return $.evolve({
          phase: Phase.Challenge({
            ownerId,
            current,
            draft,
            code: Redacted.make("")
          })
        })
      },
      SettledVerify: ($, { outcome }) => {
        const p = $.model.phase
        if (!Phase.is("Verifying")(p)) return $
        const { ownerId, current, draft } = p
        if (outcome === "signed-out")
          return $.evolve({
            phase: Phase.SignedOut(),
            error: errors.sessionExpired
          })
        if (outcome === "unavailable")
          return $.evolve({
            phase: Phase.Loading(),
            error: errors.generic
          }).run(readPhone())
        if (outcome === "rejected")
          return $.evolve({
            phase: Phase.Challenge({
              ownerId,
              current,
              draft,
              code: Redacted.make("")
            }),
            error: errors.generic
          })
        const number = Redacted.value(draft).e164
        if (!number)
          return $.evolve({
            phase: Phase.Loading(),
            error: errors.generic
          }).run(readPhone())
        const verified = Redacted.make(number)
        return $.evolve({
          phase: Phase.Editing({
            ownerId,
            current: verified,
            draft: draftFor(verified)
          }),
          status: labels.phoneNumberUpdated
        })
      },
      OpenedRemoval: ($) => {
        const p = $.model.phase
        if (!Phase.is("Editing")(p) || !p.current) return $
        const { ownerId, current, draft } = p
        return $.evolve({
          phase: Phase.Confirming({ ownerId, current, draft }),
          error: "",
          status: ""
        })
      },
      ConfirmedRemoval: ($) => {
        const p = $.model.phase
        if (!Phase.is("Confirming")(p)) return $
        const { ownerId, current, draft } = p
        return $.evolve({
          phase: Phase.Removing({ ownerId, current, draft })
        }).run(
          RemoveAccountPhone.make({ ownerId }).pipe(
            Command.map((outcome) => Message.SettledRemoval({ outcome }))
          )
        )
      },
      SettledRemoval: ($, { outcome }) => {
        const p = $.model.phase
        if (!Phase.is("Removing")(p)) return $
        const { ownerId, current, draft } = p
        if (outcome === "signed-out")
          return $.evolve({
            phase: Phase.SignedOut(),
            error: errors.sessionExpired
          })
        if (outcome === "unavailable")
          return $.evolve({
            phase: Phase.Loading(),
            error: errors.generic
          }).run(readPhone())
        if (outcome === "rejected")
          return $.evolve({
            phase: Phase.Editing({ ownerId, current, draft }),
            error: errors.generic
          })
        return $.evolve({
          phase: Phase.Editing({
            ownerId,
            current: null,
            draft: draftFor(null)
          }),
          status: labels.phoneNumberRemoved
        })
      },
      Cancelled: ($) => {
        const p = $.model.phase
        if (!Phase.is("Confirming")(p) && !Phase.is("Challenge")(p)) return $
        const { ownerId, current } = p
        return $.evolve({
          phase: Phase.Editing({
            ownerId,
            current,
            draft: Phase.is("Challenge")(p) ? draftFor(current) : p.draft
          }),
          error: "",
          status: ""
        })
      }
    },
    view: changePhoneNumberView(options)
  })
}
export const changePhoneNumberFromSettings = Effect.map(
  AuthSettings,
  (settings) =>
    readPhoneNumberOptions(settings).pipe(
      Option.filter((options) => options.changePhoneNumber),
      Option.map((options) =>
        makeChangePhoneNumber(options, settings.localization.errors)
      )
    )
)
