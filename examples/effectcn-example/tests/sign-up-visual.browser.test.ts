import { chromium } from "playwright"
import { expect, it } from "vitest"
import { startExample } from "../server/example"

const methods = [
  "Continue with Magic Link",
  "Continue with Email Code",
  "Continue with GitHub"
] as const

it.each(["/auth/sign-up", "/auth/sign-up?view=document"])(
  "shows ordered, inert sign-up methods at %s",
  async (path) => {
    const example = await startExample({ port: 0, database: "fixture" })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage()
        const url = example.origin + path
        expect((await page.goto(url))?.status()).toBe(200)
        const submit = page.getByRole("button", {
          name: "Sign Up",
          exact: true
        })
        const card = page.locator('[data-slot="card"]').filter({ has: submit })
        const order = [
          "Sign Up",
          methods[0],
          methods[1],
          "OR",
          methods[2],
          "Sign In"
        ]
        expect(
          await card
            .locator("button, span, a")
            .evaluateAll(
              (elements, labels: readonly string[]) =>
                elements
                  .map((element) => element.textContent.trim())
                  .filter((label) => labels.includes(label)),
              order
            )
        ).toStrictEqual(order)
        const requests: string[] = []
        page.on("request", (request) => {
          if (request.method() === "POST")
            requests.push(new URL(request.url()).pathname)
        })
        for (const label of methods) {
          const button = card.getByRole("button", { name: label, exact: true })
          expect(await button.isVisible()).toBe(true)
          expect(await button.isDisabled()).toBe(true)
          expect(await button.getAttribute("type")).toBe("button")
          expect(await button.getAttribute("href")).toBeNull()
          expect(await button.getAttribute("tabindex")).toBe("-1")
          await button.dispatchEvent("click")
        }
        expect(await submit.isEnabled()).toBe(true)
        expect(
          await card
            .getByRole("link", { name: "Sign In", exact: true })
            .getAttribute("href")
        ).toBe("/auth/sign-in")
        expect(page.url()).toBe(url)
        expect(requests).toStrictEqual([])
      } finally {
        await browser.close()
      }
    } finally {
      await example.close()
    }
  }
)
