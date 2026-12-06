import { type AuthClient, resolveAuthConfig } from "@better-auth-ui/core"
import "@testing-library/jest-dom/vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"
import { AdditionalField } from "../src/components/auth/additional-field"
import type * as BetterAuthUiReactModule from "@better-auth-ui/react"

const config = resolveAuthConfig({ authClient: {} as AuthClient })

vi.mock("@better-auth-ui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof BetterAuthUiReactModule>()),
  useAuth: () => config
}))

it("offers future years and the stored year in the date field's year dropdown", async () => {
  const user = userEvent.setup()
  render(
    <AdditionalField
      field={{ label: "Expiry", name: "expiry", type: "date" }}
      name="expiry"
      value={new Date(2200, 0, 1)}
      onBlur={() => {}}
      onChange={() => {}}
    />
  )

  await user.click(screen.getByRole("button", { name: "Expiry" }))
  const years = await screen.findByRole("combobox", { name: /year/iu })
  const options = within(years)
    .getAllByRole("option")
    .map((option) => option.textContent)

  const currentYear = new Date().getFullYear()
  expect(options).toContain(String(currentYear + 10))
  expect(options).toContain(String(currentYear - 100))
  expect(options).toContain("2200")
})
