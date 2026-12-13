import { chromium, type Locator } from "playwright"
import { expect, it, vi } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

const focused = (locator: Locator) =>
  locator.evaluate((el) => {
    const root = el.getRootNode()
    return (
      el ===
      (root instanceof ShadowRoot
        ? root.activeElement
        : el.ownerDocument.activeElement)
    )
  })

it("keeps passkey dialogs keyboard-contained and cancellation non-destructive on mobile and desktop", async () => {
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    webAuthnLocalhost: true,
    database: "fixture"
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      const signedIn = await page.request.post(
        `${site.origin}/api/auth/sign-in/email`,
        {
          headers: { Origin: site.origin },
          data: { email: fixture.email, password: fixture.password }
        }
      )
      expect(signedIn.status()).toBe(200)
      const unexpected: string[] = []
      await page.route("**/api/auth/passkey/**", async (route) => {
        if (!route.request().url().endsWith("/list-user-passkeys")) {
          unexpected.push(route.request().url())
          await route.abort()
          return
        }
        await route.fulfill({
          json: [
            {
              id: "fixture-device",
              name: "Fixture device",
              createdAt: "2026-01-01T00:00:00Z"
            }
          ]
        })
      })
      for (const width of [390, 1024]) {
        await page.setViewportSize({ width, height: 844 })
        await page.goto(`${site.origin}/settings/security`)
        const card = page.getByRole("region", { name: "Passkeys" })
        for (const kind of ["Add", "Rename", "Delete"] as const) {
          const title = `${kind} passkey`
          const trigger = card.getByRole("button", {
            name: kind === "Delete" ? "Delete passkey Fixture device" : title,
            exact: true
          })
          await trigger.click()
          const dialog = card.getByRole(
            kind === "Delete" ? "alertdialog" : "dialog",
            { name: title }
          )
          const input = dialog.getByRole("textbox", {
            name: kind === "Delete" ? "Fixture device" : "Name"
          })
          const initial =
            kind === "Delete"
              ? dialog.getByRole("button", { name: "Cancel" })
              : input
          await expect.poll(() => focused(initial)).toBe(true)
          expect(await input.inputValue()).toBe(
            kind === "Add" ? "" : "Fixture device"
          )
          expect(
            await input.evaluate(
              (el) => el instanceof HTMLInputElement && el.required
            )
          ).toBe(kind === "Rename")
          expect(await input.isDisabled()).toBe(kind === "Delete")
          expect(
            await input.evaluate(
              (el) => el instanceof HTMLInputElement && el.readOnly
            )
          ).toBe(kind === "Delete")
          const rect = await dialog.boundingBox()
          const mobile = {
            Add: { width: 358, height: 280 },
            Rename: { width: 358, height: 244 },
            Delete: { width: 320, height: 356 }
          }
          expect({
            width: rect?.width,
            height: Math.round(rect?.height ?? 0)
          }).toMatchObject(width === 390 ? mobile[kind] : { width: 384 })
          for (const key of ["Tab", "Shift+Tab"]) {
            for (let count = 0; count < 5; count++) {
              await page.keyboard.press(key)
              expect(
                await dialog.evaluate((el) => {
                  const root = el.getRootNode()
                  return el.contains(
                    root instanceof ShadowRoot
                      ? root.activeElement
                      : el.ownerDocument.activeElement
                  )
                })
              ).toBe(true)
            }
          }
          await page.keyboard.press("Escape")
          await dialog.waitFor({ state: "detached" })
          await expect.poll(() => focused(trigger)).toBe(true)
        }
      }
      await page.setViewportSize({ width: 320, height: 844 })
      const row = page
        .getByRole("region", { name: "Passkeys" })
        .getByRole("listitem")
      const rowBox = await row.boundingBox()
      const renameBox = await row
        .getByRole("button", { name: "Rename passkey" })
        .boundingBox()
      const deleteBox = await row
        .getByRole("button", { name: "Delete passkey Fixture device" })
        .boundingBox()
      if (!rowBox || !renameBox || !deleteBox)
        throw new Error("Missing passkey row controls")
      expect(renameBox.y).toBe(deleteBox.y)
      expect(renameBox.x).toBeGreaterThanOrEqual(rowBox.x)
      expect(deleteBox.x + deleteBox.width).toBeLessThanOrEqual(
        rowBox.x + rowBox.width
      )
      expect(rowBox.height).toBeLessThanOrEqual(108)
      await page.setViewportSize({ width: 390, height: 844 })
      const inline = page.locator("#inline-passkeys")
      await page.addScriptTag({
        type: "module",
        content: `
        import { startPreview } from "/src/stories/passkey/inline-preview.ts"
        const host = document.createElement("div")
        host.id = "inline-passkeys"
        document.body.append(host)
        const root = host.attachShadow({ mode: "open" })
        for (const sheet of document.querySelectorAll('style,link[rel="stylesheet"]')) root.append(sheet.cloneNode(true))
        const mount = document.createElement("div")
        mount.style.fontFamily = '"Inter Variable", sans-serif'
        mount.style.setProperty("--passkey-dialog-font", '"Geist Variable", sans-serif')
        root.append(mount)
        startPreview(mount, "passkeys")
      `
      })
      for (const kind of ["Add", "Rename", "Delete"] as const) {
        const title = `${kind} passkey`
        const trigger = inline.getByRole("button", {
          name: kind === "Delete" ? "Delete passkey Passkey" : title,
          exact: true
        })
        await trigger.click()
        const dialog = inline.getByRole(
          kind === "Delete" ? "alertdialog" : "dialog",
          { name: title }
        )
        const first =
          kind === "Delete"
            ? dialog.getByRole("button", { name: "Cancel" })
            : dialog.getByRole("textbox", { name: "Name" })
        const last = dialog.getByRole("button", {
          name: kind === "Delete" ? title : "Close"
        })
        await expect.poll(() => focused(first)).toBe(true)
        const checkAddDescription = async () => {
          await page.evaluate(() => document.fonts.ready.then(() => true))
          const height = await dialog.evaluate((el) => {
            const p = el.querySelector("p")
            if (!p) throw new Error("Missing description")
            const styles = getComputedStyle(p)
            const range = document.createRange()
            range.selectNodeContents(p)
            return {
              height: el.getBoundingClientRect().height,
              lines: range.getClientRects().length,
              width: p.getBoundingClientRect().width,
              font: styles.font,
              tracking: styles.letterSpacing
            }
          })
          expect(height, JSON.stringify(height)).toMatchObject({ lines: 1 })
          expect(height.font).toContain("Geist Variable")
          expect(Math.round(height.height)).toBe(280)
        }
        if (kind === "Add") await checkAddDescription()
        await page.keyboard.press("Shift+Tab")
        await expect.poll(() => focused(last)).toBe(true)
        await page.keyboard.press("Tab")
        await expect.poll(() => focused(first)).toBe(true)
        await page.keyboard.press("Escape")
        await dialog.waitFor({ state: "detached" })
        await expect.poll(() => focused(trigger)).toBe(true)
      }
      const inlineRow = inline.getByRole("listitem")
      const widths = () =>
        inlineRow
          .getByRole("button")
          .evaluateAll((controls) =>
            controls.map((control) => control.getBoundingClientRect().width)
          )
      const naturalWidths = await widths()
      await page.setViewportSize({ width: 320, height: 844 })
      // Model the bordered, inset docs canvas at the narrowest supported viewport.
      await inline.evaluate((el) => {
        el.style.width = "calc(100vw - 4rem - 2px)"
      })
      const deleteTrigger = inline.getByRole("button", {
        name: "Delete passkey Passkey"
      })
      await deleteTrigger.click()
      const deleteDialog = inline.getByRole("alertdialog", {
        name: "Delete passkey"
      })
      const deleteRect = await deleteDialog.boundingBox()
      expect(deleteRect?.width).toBe(320)
      expect(Math.round(deleteRect?.height ?? 0)).toBe(356)
      await page.keyboard.press("Escape")
      await deleteDialog.waitFor({ state: "detached" })
      expect(await widths()).toStrictEqual(naturalWidths)
      expect(
        await inlineRow.evaluate((el) => el.getBoundingClientRect().height)
      ).toBeLessThanOrEqual(108)
      expect(
        await inlineRow.evaluate((el) => el.scrollWidth <= el.clientWidth)
      ).toBe(true)
      expect(unexpected).toStrictEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}, 30_000)

it("registers, renames, and removes real local passkeys after refreshing a stale session", async () => {
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    webAuthnLocalhost: true,
    database: "fixture"
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(5000)
      const signIn = () =>
        page.request.post(`${site.origin}/api/auth/sign-in/email`, {
          headers: { Origin: site.origin },
          data: { email: fixture.email, password: fixture.password }
        })
      expect((await signIn()).status()).toBe(200)
      const security = `${site.origin}/settings/security`
      await page.goto(security)
      const card = page.getByRole("region", { name: "Passkeys" })
      await card
        .getByText("No passkeys", { exact: true })
        .waitFor({ timeout: 5000 })
      const cdp = await page.context().newCDPSession(page)
      await cdp.send("WebAuthn.enable")
      const connectAuthenticator = () =>
        cdp.send("WebAuthn.addVirtualAuthenticator", {
          options: {
            protocol: "ctap2",
            transport: "internal",
            hasResidentKey: true,
            hasUserVerification: true,
            isUserVerified: true,
            automaticPresenceSimulation: true
          }
        })
      const firstDevice = await connectAuthenticator()
      const add = async (name: string) => {
        await card
          .getByRole("button", { name: "Add passkey", exact: true })
          .first()
          .click()
        const dialog = card.getByRole("dialog", { name: "Add passkey" })
        await dialog.getByRole("textbox", { name: "Name" }).fill(name)
        await dialog.getByRole("button", { name: "Add passkey" }).click()
      }

      const realNow = Date.now.bind(Date)
      const clock = vi.spyOn(Date, "now").mockImplementation(() => {
        const now = realNow()
        return now + 2 * 86_400_000
      })
      try {
        const [denied] = await Promise.all([
          page.waitForResponse((r) =>
            new URL(r.url()).pathname.endsWith(
              "/passkey/generate-register-options"
            )
          ),
          add("Stale")
        ])
        expect(denied.status()).toBe(403)
        expect(await denied.json()).toStrictEqual({ code: "SESSION_NOT_FRESH" })
        await card.getByRole("dialog", { name: "Sign in again" }).waitFor()
        await card.getByText("No passkeys", { exact: true }).waitFor()
      } finally {
        clock.mockRestore()
      }
      await card.getByRole("button", { name: "Sign in again" }).click()
      await page.waitForURL(/\/auth\/sign-in\?/u)
      expect(
        (await page.request.get(security, { maxRedirects: 0 })).status()
      ).toBe(303)
      await page.getByLabel("Username", { exact: true }).fill(fixture.email)
      await page.getByLabel("Password", { exact: true }).fill(fixture.password)
      await page.getByRole("button", { name: "Sign In", exact: true }).click()
      await page.waitForURL(security)

      const register = async (name: string) => {
        const [result] = await Promise.all([
          page.waitForResponse((r) =>
            r.url().endsWith("/passkey/verify-registration")
          ),
          add(name)
        ])
        expect(result.status()).toBe(200)
        expect(await result.json()).toStrictEqual({
          id: expect.any(String),
          name: name.trim() || null,
          createdAt: expect.any(String)
        })
      }
      await card.getByText("No passkeys", { exact: true }).waitFor()
      const [listed] = await Promise.all([
        page.waitForResponse((r) =>
          r.url().endsWith("/passkey/list-user-passkeys")
        ),
        register("  Fixture device  ")
      ])
      expect(listed.status()).toBe(200)
      const rows = card.getByRole("list").getByRole("listitem")
      const row = (name: string) =>
        rows.filter({ has: page.getByText(name, { exact: true }) })
      await expect.poll(() => rows.count()).toBe(1)
      await row("Fixture device").waitFor()
      // Better Auth excludes credentials already registered to this account.
      await cdp.send("WebAuthn.removeVirtualAuthenticator", firstDevice)
      const secondDevice = await connectAuthenticator()
      await register("  ")
      await row("Passkey").waitFor()

      await row("Fixture device")
        .getByRole("button", { name: "Rename passkey" })
        .click()
      const rename = card.getByRole("dialog", { name: "Rename passkey" })
      await rename.getByRole("textbox", { name: "Name" }).fill("  ")
      await rename.getByRole("button", { name: "Save changes" }).click()
      await rename.getByRole("alert").getByText("Enter a name.").waitFor()
      await row("Fixture device").waitFor()
      await rename
        .getByRole("textbox", { name: "Name" })
        .fill("  Renamed device  ")
      await rename.getByRole("button", { name: "Save changes" }).click()
      await row("Renamed device").waitFor()

      await row("Renamed device")
        .getByRole("button", { name: "Delete passkey Renamed device" })
        .click()
      const confirm = card.getByRole("alertdialog", { name: "Delete passkey" })
      await confirm.getByRole("button", { name: "Cancel" }).click()
      await row("Renamed device").waitFor()
      await row("Renamed device")
        .getByRole("button", { name: "Delete passkey Renamed device" })
        .click()
      await confirm.getByRole("button", { name: "Delete passkey" }).click()
      await row("Renamed device").waitFor({ state: "detached" })
      await page.reload()
      await row("Passkey").waitFor()
      expect(await card.getByRole("listitem").count()).toBe(1)
      await cdp.send("WebAuthn.removeVirtualAuthenticator", secondDevice)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}, 30_000)
