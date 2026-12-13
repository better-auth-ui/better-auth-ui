import type { PhoneNumberValue } from "@better-auth-ui/core/plugins/phone-number"
import { Effect, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { expect, it } from "vitest"
import {
  initialPhoneNumberValue,
  internationalPhoneField
} from "./components/auth/phone-number/international-phone-field"

const options = { countries: ["US", "GB"], locale: "fr" } as const
const Draft = Schema.Redacted(
  Schema.declare<PhoneNumberValue>(
    (v): v is PhoneNumberValue =>
      typeof v === "object" &&
      v !== null &&
      "country" in v &&
      "display" in v &&
      "isValid" in v
  )
)
const Message = UiSchema.TaggedEnum({ EditedNumber: { draft: Draft } })
const FieldScene = Html.component({
  name: "PhoneConsumer",
  model: Draft,
  message: Message,
  restore: false
}).make({
  init: () => Redacted.make(initialPhoneNumberValue(options)),
  update: { EditedNumber: ($, { draft }) => $.set(draft) },
  view: (h, draft) => {
    const value = Redacted.value(draft)
    return h.div.children(
      internationalPhoneField(h, {
        ...options,
        value,
        onChange: (next) => Message.EditedNumber({ draft: Redacted.make(next) })
      }),
      h.output.children(
        !value.isValid && value.e164 === undefined && "incomplete",
        value.isValid && value.e164 === "+12025550123" && "normalized"
      )
    )
  }
})

it("uses the configured default, then the first configured country, then US", () => {
  expect(
    initialPhoneNumberValue({ ...options, defaultCountry: "GB" }).country
  ).toBe("GB")
  expect(initialPhoneNumberValue({ countries: ["GB", "US"] }).country).toBe(
    "GB"
  )
  expect(initialPhoneNumberValue({}).country).toBe("US")
})

it("restricts and localizes choices, formats national input and clears international input on country changes", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(FieldScene, {})
        const phone = Locator.attr("name", "phoneNumber")
        const country = Locator.tag("select")
        scene
          .expect(Locator.text("🇬🇧 Royaume-Uni +44"))
          .toExist()
          .expect(Locator.attr("value", "FR"))
          .toBeAbsent()
        scene
          .change(country, { value: "GB" })
          .expect(Locator.text("🇬🇧 +44"))
          .toHaveAttribute("aria-hidden", "true")
          .expect(Locator.attr("value", "GB"))
          .toHaveAttribute("selected", "")
          .fire(phone, "input", { value: "20" })
          .expect(phone)
          .toHaveValue("20")
          .expect(Locator.text("incomplete"))
          .toExist()
        scene
          .change(country, { value: "US" })
          .expect(phone)
          .toHaveValue("20")
          .fire(phone, "input", { value: "2025550123" })
          .expect(phone)
          .toHaveValue("(202) 555-0123")
          .expect(Locator.text("normalized"))
          .toExist()
        scene
          .fire(phone, "input", { value: "12" })
          .expect(Locator.text("incomplete"))
          .toExist()
          .fire(phone, "input", { value: "+12025550123" })
          .change(country, { value: "GB" })
          .expect(phone)
          .toHaveValue("")
          .expect(Locator.text("incomplete"))
          .toExist()
        expect(scene.current.emitted).toStrictEqual([])
      })
    )
  ))
