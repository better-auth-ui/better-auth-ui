import {
  resolveAuthConfig,
  type AdditionalField as FieldConfig,
  type AdditionalFieldFormValue,
  type AuthClient
} from "@better-auth-ui/core"
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from "@testing-library/react"
import { useState } from "react"
import { afterEach, assert, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import { AdditionalField } from "../src/components/auth/additional-field"
import "../src/styles/app.css"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"

const config = resolveAuthConfig({ authClient: {} as AuthClient })
vi.mock("@better-auth-ui/react", async (original) => ({
  ...(await original<typeof BetterAuthUiReactModule>()),
  useAuth: () => config
}))
afterEach(cleanup)

function ControlledField({
  field,
  initial = null,
  isInvalid,
  isPending = false
}: {
  field: FieldConfig
  initial?: AdditionalFieldFormValue
  isInvalid?: boolean
  isPending?: boolean
}) {
  const [value, setValue] = useState(initial)
  return (
    <form
      // Keep the popup inside the viewport. React Aria closes it on page scroll.
      className="p-6"
      onSubmit={(event) => {
        event.preventDefault()
      }}
    >
      <AdditionalField
        name={field.name}
        field={field}
        value={value}
        onChange={setValue}
        onBlur={vi.fn<() => void>()}
        isInvalid={isInvalid}
        errors={isInvalid ? [{ message: "Fix this field" }] : undefined}
        isPending={isPending}
      />
      <output aria-label="Current value">
        {value instanceof Date ? value.toISOString() : String(value)}
      </output>
    </form>
  )
}

function closestForm(element: Element) {
  const form = element.closest("form")
  assert.exists(form, "Expected the field to be inside a form")
  return form
}

const options = [
  { value: "red", label: "Red" },
  { value: "blue", label: "Blue" }
]

describe("React Aria additional fields", () => {
  it("selects a value with the keyboard", async () => {
    render(
      <ControlledField
        field={{
          name: "color",
          type: "string",
          inputType: "select",
          label: "Color",
          options
        }}
      />
    )
    const trigger = screen.getByRole("button", { name: /Color/u })
    trigger.focus()
    await userEvent.keyboard("{ArrowDown}")
    const option = await screen.findByRole("option", { name: "Blue" })
    await userEvent.click(option)
    expect(screen.getByLabelText("Current value").textContent).toBe("blue")
    expect(new FormData(closestForm(trigger)).get("color")).toBe("blue")
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger)
    })
  })

  it("filters combobox options and selects a key with the keyboard", async () => {
    render(
      <ControlledField
        field={{
          name: "color",
          type: "string",
          inputType: "combobox",
          label: "Color",
          options
        }}
      />
    )
    const input = screen.getByRole("combobox", { name: "Color" })
    await userEvent.type(input, "Blu")
    const blue = await screen.findByRole("option", { name: "Blue" })
    await waitFor(() => {
      expect(screen.queryByRole("option", { name: "Red" })).toBeNull()
    })
    await userEvent.keyboard("{ArrowDown}")
    await waitFor(() => {
      expect(input.getAttribute("aria-activedescendant")).toBe(blue.id)
    })
    await userEvent.keyboard("{Enter}")
    await waitFor(() => {
      expect(screen.getByLabelText("Current value").textContent).toBe("blue")
    })
    expect(new FormData(closestForm(input)).get("color")).toBe("blue")
  })

  it.each(["checkbox", "switch"] as const)(
    "changes a %s with the keyboard",
    async (inputType) => {
      render(
        <ControlledField
          field={{
            name: "enabled",
            type: "boolean",
            inputType,
            label: "Enabled"
          }}
          initial={false}
        />
      )
      const input = screen.getByRole(inputType, { name: "Enabled" })
      input.focus()
      await userEvent.keyboard(" ")
      expect(screen.getByLabelText("Current value").textContent).toBe("true")
    }
  )

  it("changes a slider and includes its value in FormData", async () => {
    render(
      <ControlledField
        field={{
          name: "amount",
          type: "number",
          inputType: "slider",
          label: <span>Amount</span>,
          min: 0,
          max: 10,
          step: 1
        }}
        initial={3}
      />
    )
    const slider = screen.getByRole("slider", { name: "Amount" })
    slider.focus()
    await userEvent.keyboard("{ArrowRight}")
    expect(screen.getByLabelText("Current value").textContent).toBe("4")
    expect(new FormData(closestForm(slider)).get("amount")).toBe("4")
  })

  it("selects a calendar date and restores focus", async () => {
    render(
      <ControlledField
        field={{
          name: "date",
          type: "date",
          inputType: "date",
          label: "Date",
          placeholder: "Choose date"
        }}
        initial={new Date(2026, 10, 3)}
      />
    )
    const trigger = screen.getByRole("button", { name: "Date" })
    await userEvent.click(trigger)
    const calendar = await screen.findByRole("grid")
    const day = calendar.querySelector<HTMLElement>(
      '[role="button"][aria-label*="November 4"]'
    )
    assert.exists(day)
    await userEvent.click(day)
    await waitFor(() => {
      expect(screen.queryByRole("grid")).toBeNull()
    })
    expect(
      new Date(screen.getByLabelText("Current value").textContent).getDate()
    ).toBe(4)
    expect(document.activeElement).toBe(trigger)
  })

  it("keeps date and time together when the time changes", () => {
    render(
      <ControlledField
        field={{
          name: "date",
          type: "date",
          inputType: "datetime",
          label: "Date"
        }}
        initial={new Date(2026, 10, 3, 9, 30)}
      />
    )
    fireEvent.change(screen.getByLabelText(config.localization.settings.time), {
      target: { value: "11:45:00" }
    })
    const value = new Date(screen.getByLabelText("Current value").textContent)
    expect([
      value.getFullYear(),
      value.getMonth(),
      value.getDate(),
      value.getHours(),
      value.getMinutes()
    ]).toStrictEqual([2026, 10, 3, 11, 45])
  })

  it.each([
    ["select", "button"],
    ["date", "button"]
  ] as const)(
    "shows the invalid state on the %s trigger",
    (inputType, role) => {
      const field: FieldConfig = {
        name: inputType,
        type: inputType === "date" ? "date" : "string",
        inputType,
        label: "Invalid",
        options
      }
      const { unmount } = render(<ControlledField field={field} />)
      const validBorder = getComputedStyle(
        screen.getByRole(role, { name: /Invalid/u })
      ).borderColor
      unmount()

      render(<ControlledField field={field} isInvalid />)
      const trigger = screen.getByRole(role, { name: /Invalid/u })
      expect(getComputedStyle(trigger).borderColor).not.toBe(validBorder)
    }
  )

  it("links the date trigger to its error message", () => {
    render(
      <ControlledField
        field={{ name: "date", type: "date", inputType: "date", label: "Date" }}
        isInvalid
      />
    )
    const trigger = screen.getByRole("button", { name: "Date" })
    const describedBy = trigger.getAttribute("aria-describedby")
    assert.exists(describedBy)
    expect(document.querySelector(`#${describedBy}`)?.textContent).toBe(
      "Fix this field"
    )
  })

  it.each([
    ["checkbox", "checkbox", "boolean"],
    ["slider", "slider", "number"]
  ] as const)(
    "marks an invalid %s for assistive technology",
    (inputType, role, type) => {
      render(
        <ControlledField
          field={{ name: inputType, type, inputType, label: "Invalid" }}
          isInvalid
        />
      )
      expect(
        screen.getByRole(role, { name: "Invalid" }).getAttribute("aria-invalid")
      ).toBe("true")
    }
  )
})
