import {
  createPhoneNumberValue,
  getPhoneNumberCountries,
  phoneNumberLocalization,
  type PhoneNumberAdapter,
  type PhoneNumberCountryCode,
  type PhoneNumberValue
} from "@better-auth-ui/core/plugins/phone-number"
import { Array, Option } from "effect"
import type { Html } from "effect/ui/html"
import { inputVariants } from "#ui/input"

type PhoneFieldOptions = {
  readonly adapter?: PhoneNumberAdapter | undefined
  readonly countries?: readonly PhoneNumberCountryCode[] | undefined
  readonly defaultCountry?: PhoneNumberCountryCode | undefined
  readonly locale?: string | undefined
}

export function initialPhoneNumberValue(options: PhoneFieldOptions) {
  return createPhoneNumberValue(
    "",
    options.defaultCountry ?? options.countries?.[0] ?? "US",
    options.adapter
  )
}

export function internationalPhoneField<Msg>(
  h: Html.H<Msg>,
  options: PhoneFieldOptions & {
    readonly value: Pick<PhoneNumberValue, "country" | "display">
    readonly onChange: (value: PhoneNumberValue) => Msg
    readonly disabled?: boolean | undefined
    readonly countryLabel?: string | undefined
    readonly phoneLabel?: string | undefined
    readonly placeholder?: string | undefined
    readonly error?: string | undefined
    readonly name?: string | undefined
  }
) {
  const {
    adapter,
    value,
    error,
    disabled = false,
    name = "phoneNumber",
    onChange
  } = options
  const countries = getPhoneNumberCountries(options.locale, options.countries)
  const selected = Option.getOrUndefined(
    Array.findFirst(countries, (country) => country.code === value.country)
  )
  return h.div.class("grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2").children(
    h.label.class("grid min-w-0 gap-2 text-sm font-medium").children(
      options.countryLabel ?? phoneNumberLocalization.country,
      h.span.class("relative").children(
        selected &&
          h.span
            .attr("aria-hidden", "true")
            .class(
              "pointer-events-none absolute inset-y-0 left-3 z-10 flex items-center"
            )
            .children(`${selected.flag} ${selected.callingCode}`),
        h.select
          .attr(
            "aria-label",
            options.countryLabel ?? phoneNumberLocalization.country
          )
          .class(
            inputVariants({
              class: "text-transparent [&>option]:text-foreground"
            })
          )
          .disabled(disabled)
          .on("change", ({ value: code }) => {
            const maybeCountry = Array.findFirst(
              countries,
              (country) => country.code === code
            )
            if (Option.isNone(maybeCountry)) return undefined
            const input = value.display.startsWith("+") ? "" : value.display
            return onChange(
              createPhoneNumberValue(input, maybeCountry.value.code, adapter)
            )
          })
          .children(
            ...Array.map(countries, (country) =>
              h.option
                .key(country.code)
                .attrs({
                  value: country.code,
                  selected: country.code === value.country ? "" : undefined
                })
                .children(
                  `${country.flag} ${country.label} ${country.callingCode}`
                )
            )
          )
      )
    ),
    h.div.class("grid gap-2").children(
      h.label.class("grid gap-2 text-sm font-medium").children(
        options.phoneLabel ?? phoneNumberLocalization.phoneNumber,
        h.input
          .class(inputVariants())
          .attrs({
            type: "tel",
            name,
            autocomplete: "tel-national",
            inputmode: "tel",
            required: "",
            placeholder:
              options.placeholder ??
              phoneNumberLocalization.phoneNumberPlaceholder,
            "aria-invalid": error ? "true" : undefined,
            "aria-describedby": error ? h.id(name, "error") : undefined
          })
          .disabled(disabled)
          .value(value.display)
          .on("input", ({ value: input }) =>
            onChange(createPhoneNumberValue(input, value.country, adapter))
          )
      ),
      error &&
        h.p
          .id(h.id(name, "error"))
          .attr("role", "alert")
          .class("text-xs text-destructive")
          .children(error)
    )
  )
}
