import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, assert, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { AdditionalField } from "../src/components/auth/additional-field"
import { OpenEmailButton } from "../src/components/auth/open-email-button"
import { RemovePhoneNumberDialog } from "../src/components/auth/phone-number/remove-phone-number-dialog"
import "../src/styles/globals.css"
import type * as BetterAuthUiSolidModule from "@better-auth-ui/solid"

const config = resolveAuthConfig({
  authClient: {} as AuthClient,
  navigate: () => {}
})

vi.mock("@better-auth-ui/solid", async (importOriginal) => ({
  ...(await importOriginal<typeof BetterAuthUiSolidModule>()),
  useAuth: () => config
}))

afterEach(cleanup)

describe("Solid/Zaidan additional date field", () => {
  it("selects a day from the calendar and closes the popover", async () => {
    const onChange = vi.fn<(value: unknown) => void>()
    render(() => (
      <AdditionalField
        field={{
          label: "Birthday",
          name: "birthday",
          placeholder: "Pick a date",
          type: "date"
        }}
        name="birthday"
        value={new Date(2024, 4, 10)}
        onBlur={() => {}}
        onChange={onChange}
      />
    ))

    await userEvent.click(screen.getByRole("button", { name: "Birthday" }))
    const day = await screen.findByRole("button", { name: /May 15/u })
    await userEvent.click(day)

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledOnce()
    })
    const selected = onChange.mock.calls[0]?.[0]
    expect(selected).toBeInstanceOf(Date)
    expect((selected as Date).getFullYear()).toBe(2024)
    expect((selected as Date).getMonth()).toBe(4)
    expect((selected as Date).getDate()).toBe(15)
    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /May 15/u })).toBeNull()
    })
  })
  it("offers future years and the stored year in the year dropdown", async () => {
    render(() => (
      <AdditionalField
        field={{ label: "Expiry", name: "expiry", type: "date" }}
        name="expiry"
        value={new Date(2200, 0, 1)}
        onBlur={() => {}}
        onChange={() => {}}
      />
    ))

    await userEvent.click(screen.getByRole("button", { name: "Expiry" }))
    const years = await screen.findByRole("combobox", { name: /year/iu })
    const options = [...(years as HTMLSelectElement).options].map(
      (option) => option.textContent
    )

    expect(options).toContain(String(new Date().getFullYear() + 10))
    expect(options).toContain("2200")
    expect(options).toContain(String(new Date().getFullYear() - 100))
  })
})

describe("Solid/Zaidan remove phone number dialog", () => {
  it("confirms and closes the dialog", async () => {
    const onConfirm = vi.fn<() => void>()
    render(() => (
      <RemovePhoneNumberDialog
        cancelLabel="Cancel"
        description="You will no longer sign in with this number."
        isPending={false}
        label="Remove"
        title="Remove phone number"
        onConfirm={onConfirm}
      />
    ))

    await userEvent.click(screen.getByRole("button", { name: "Remove" }))
    const dialog = await screen.findByRole("alertdialog")
    const confirmButton = screen
      .getAllByRole("button", { name: "Remove" })
      .at(-1)
    assert.isDefined(confirmButton)
    await userEvent.click(confirmButton)

    expect(onConfirm).toHaveBeenCalledOnce()
    await waitFor(() => {
      expect(dialog.isConnected).toBe(false)
    })
  })
})

describe("Solid/Zaidan open email button", () => {
  it("shows the QR code tooltip when the button gets focus", async () => {
    render(() => <OpenEmailButton email="ada@gmail.com" />)

    const button = await screen.findByRole("button", { name: /Gmail/u })
    button.focus()

    const tooltip = await screen.findByRole("tooltip")
    expect(tooltip).toHaveTextContent("Gmail")
    expect(tooltip.querySelector("svg")).not.toBeNull()
  })
})
