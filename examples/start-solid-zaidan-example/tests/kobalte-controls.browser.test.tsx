import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { createSignal } from "solid-js"
import { afterEach, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { AdditionalField } from "../src/components/auth/additional-field"
import {
  OrganizationTableSelectAll,
  OrganizationTableSelectRow
} from "../src/components/auth/organization/organization-table-selection"
import { OtpField } from "../src/components/auth/otp-field"
import { Checkbox } from "../src/components/ui/checkbox"
import "../src/styles/globals.css"

afterEach(cleanup)

describe("Solid/Zaidan checkbox", () => {
  it("toggles once when the box is clicked inside a label", async () => {
    const [checked, setChecked] = createSignal(false)
    render(() => (
      <label>
        <span>Admin</span>
        <Checkbox
          checked={checked()}
          id="admin"
          onChange={(value) => {
            setChecked(value)
          }}
        />
      </label>
    ))
    const control = document.querySelector<HTMLElement>(
      '[data-slot="checkbox"] > div'
    )
    expect(control).not.toBeNull()

    await userEvent.click(control as HTMLElement)
    await waitFor(() => {
      expect(checked()).toBe(true)
    })
    expect(screen.getByRole("checkbox", { name: "Admin" })).toHaveProperty(
      "checked",
      true
    )

    await userEvent.click(screen.getByText("Admin"))
    await waitFor(() => {
      expect(checked()).toBe(false)
    })
  })
})

describe("Solid/Zaidan organization table selection", () => {
  it("names the row and page selection checkboxes", async () => {
    const onCheckedChange = vi.fn<(checked: boolean) => void>()
    const toggleSelected = vi.fn<(event: unknown) => void>()
    render(() => (
      <>
        <OrganizationTableSelectAll
          allSelected={false}
          localization={{ selectAllRows: "Select all rows on this page" }}
          onCheckedChange={onCheckedChange}
          someSelected={false}
        />
        <OrganizationTableSelectRow
          localization={{ selectRow: "Select row" }}
          row={{
            getCanSelect: () => true,
            getIsSelected: () => false,
            getToggleSelectedHandler: () => toggleSelected
          }}
        />
      </>
    ))

    screen
      .getByRole("checkbox", { name: "Select all rows on this page" })
      .focus()
    await userEvent.keyboard(" ")
    screen.getByRole("checkbox", { name: "Select row" }).focus()
    await userEvent.keyboard(" ")

    expect(onCheckedChange).toHaveBeenCalledWith(true)
    expect(toggleSelected).toHaveBeenCalledWith({
      shiftKey: false,
      target: { checked: true }
    })
  })
})

describe("Solid/Zaidan additional boolean fields", () => {
  it.each(["checkbox", "switch"] as const)(
    "names the %s and reports blur",
    async (inputType) => {
      const onBlur = vi.fn<() => void>()
      render(() => (
        <>
          <AdditionalField
            field={{
              inputType,
              label: "Newsletter",
              name: "newsletter",
              type: "boolean"
            }}
            name="newsletter"
            value={false}
            onBlur={onBlur}
            onChange={() => {}}
          />
          <button type="button">Next</button>
        </>
      ))
      const control = screen.getByRole(inputType, { name: "Newsletter" })
      control.focus()
      await userEvent.tab()
      expect(onBlur).toHaveBeenCalledOnce()
    }
  )
})

describe("Solid/Zaidan one-time code input", () => {
  it("reports each typed digit and clears slots when the code resets", async () => {
    const [code, setCode] = createSignal("")
    const onInput = vi.fn<(value: string) => void>((value) => {
      setCode(value)
    })
    const onComplete = vi.fn<(value: string) => void>()
    render(() => (
      <OtpField
        label="Code"
        length={6}
        value={code()}
        onInput={onInput}
        onComplete={onComplete}
      />
    ))
    const input = screen.getByRole("textbox", { name: "Code" })
    const slotText = () =>
      [...document.querySelectorAll('[data-slot="input-otp-slot"]')]
        .map((slot) => slot.textContent)
        .join("")

    await userEvent.type(input, "123")
    expect(document.activeElement).toBe(input)
    expect(onInput).toHaveBeenLastCalledWith("123")
    expect(slotText()).toBe("123")

    await userEvent.type(input, "456")
    expect(onComplete).toHaveBeenCalledWith("123456")

    setCode("")
    await waitFor(() => {
      expect(slotText()).toBe("")
    })
    expect(input).toHaveProperty("value", "")
  })
})
