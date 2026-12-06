import {
  createPhoneNumberValue,
  defaultPhoneNumberAdapter
} from "@better-auth-ui/core/plugins/phone-number"
import { render, screen } from "@testing-library/react"
import { expect, it, vi } from "vitest"
import { InternationalPhoneField } from "../src/components/auth/phone-number/international-phone-field"
import "../src/styles/app.css"

it("shows only the flag and calling code in the country trigger", () => {
  render(
    <InternationalPhoneField
      adapter={defaultPhoneNumberAdapter}
      countryCodes={["DE", "US"]}
      countryLabel="Country"
      locale="en"
      phoneLabel="Phone number"
      placeholder="Phone number"
      value={createPhoneNumberValue("", "DE")}
      onChange={vi.fn<() => void>()}
    />
  )
  const trigger = screen.getByRole("button", { name: /Country/u })
  expect(trigger.textContent).toContain("+49")
  expect(trigger.textContent).not.toContain("Germany")
})
