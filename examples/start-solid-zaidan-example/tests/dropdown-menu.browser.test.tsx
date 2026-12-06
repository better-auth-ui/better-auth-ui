import { cleanup, render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, describe, expect, it, vi } from "vitest"
import { userEvent } from "vitest/browser"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "../src/components/ui/dropdown-menu"
import "../src/styles/globals.css"

afterEach(cleanup)

function renderMenu(options: { closeOnSelect?: boolean } = {}) {
  const onSelect = vi.fn<() => void>()
  const onDisabledSelect = vi.fn<() => void>()
  const onCheckedChange = vi.fn<(checked: boolean) => void>()

  render(() => (
    <DropdownMenu>
      <DropdownMenuTrigger>Open menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem
          closeOnSelect={options.closeOnSelect}
          onSelect={onSelect}
        >
          Switch organization
        </DropdownMenuItem>
        <DropdownMenuItem disabled onSelect={onDisabledSelect}>
          Disabled action
        </DropdownMenuItem>
        <DropdownMenuCheckboxItem onChange={onCheckedChange}>
          Show archived
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ))

  return { onCheckedChange, onDisabledSelect, onSelect }
}

async function openMenu() {
  await userEvent.click(screen.getByRole("button", { name: "Open menu" }))
  return screen.findByRole("menu")
}

// Kobalte closes the menu 1ms after selection.
function waitPastCloseDelay() {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, 50)
  })
}

async function expectMenuClosed() {
  await waitFor(() => {
    expect(screen.queryByRole("menu")).toBeNull()
  })
}

describe("Solid/Zaidan dropdown menu item", () => {
  it("selects once and closes on a virtual click", async () => {
    const { onSelect } = renderMenu()
    await openMenu()

    screen.getByRole("menuitem", { name: "Switch organization" }).click()

    await expectMenuClosed()
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it("keeps the menu open on a virtual click when closeOnSelect is false", async () => {
    const { onSelect } = renderMenu({ closeOnSelect: false })
    const menu = await openMenu()

    screen.getByRole("menuitem", { name: "Switch organization" }).click()

    expect(onSelect).toHaveBeenCalledOnce()
    await waitPastCloseDelay()
    expect(menu.isConnected).toBe(true)
  })

  it("selects once on a pointer click", async () => {
    const { onSelect } = renderMenu()
    await openMenu()

    await userEvent.click(
      screen.getByRole("menuitem", { name: "Switch organization" })
    )

    await expectMenuClosed()
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it("selects once with Enter", async () => {
    const { onSelect } = renderMenu()
    await openMenu()

    screen.getByRole("menuitem", { name: "Switch organization" }).focus()
    await userEvent.keyboard("{Enter}")

    await expectMenuClosed()
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it("ignores virtual clicks on disabled items", async () => {
    const { onDisabledSelect } = renderMenu()
    const menu = await openMenu()

    screen.getByRole("menuitem", { name: "Disabled action" }).click()

    await waitPastCloseDelay()
    expect(onDisabledSelect).not.toHaveBeenCalled()
    expect(menu.isConnected).toBe(true)
  })

  it("selects a link item once with Enter and follows the link once", async () => {
    const onSelect = vi.fn<() => void>()
    const onClick = vi.fn<(event: MouseEvent) => void>((event) => {
      event.preventDefault()
    })
    render(() => (
      <DropdownMenu>
        <DropdownMenuTrigger>Open menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            as="a"
            href="/settings"
            onClick={onClick}
            onSelect={onSelect}
          >
            Settings
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    ))
    await openMenu()

    screen.getByRole("menuitem", { name: "Settings" }).focus()
    await userEvent.keyboard("{Enter}")

    await expectMenuClosed()
    expect(onSelect).toHaveBeenCalledOnce()
    expect(onClick).toHaveBeenCalledOnce()
  })

  it("toggles a checkbox item once on a virtual click", async () => {
    const { onCheckedChange } = renderMenu()
    await openMenu()

    screen.getByRole("menuitemcheckbox", { name: "Show archived" }).click()

    expect(onCheckedChange).toHaveBeenCalledExactlyOnceWith(true)
  })
})
