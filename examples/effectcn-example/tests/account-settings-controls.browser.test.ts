import { chromium, type Locator } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

async function styles(
  locator: Locator,
  properties: readonly string[],
  pseudo?: string
) {
  return locator.evaluate(
    (element, { names, part }) => {
      const computed = getComputedStyle(element, part)
      return names.map((name) => computed.getPropertyValue(name))
    },
    { names: properties, part: pseudo }
  )
}

// Measured from the Nova Account settings and Multiple sessions shadcn stories.
it.each([
  { mode: "light", width: 1024 },
  { mode: "dark", width: 1024 },
  { mode: "light", width: 390 },
  { mode: "dark", width: 390 }
] as const)(
  "matches Nova account controls in $mode at $width px",
  async ({ mode, width }) => {
    const site = await startExampleSite({
      port: await availablePort(),
      dev: false,
      inspect: false,
      database: "fixture",
      captureAccountEmailChangeOtp: () => undefined
    })
    try {
      const executablePath = process.env["CHROMIUM_PATH"]
      const browser = await chromium.launch(
        executablePath ? { executablePath } : {}
      )
      try {
        const page = await browser.newPage({
          colorScheme: mode,
          viewport: { width, height: 950 }
        })
        page.setDefaultTimeout(5000)
        const headers = { Origin: site.origin }
        expect(
          (
            await page.request.post(
              `${site.origin}/api/auth/sign-in/username`,
              {
                headers,
                data: {
                  username: "fixture.account",
                  password: fixture.password
                }
              }
            )
          ).status()
        ).toBe(200)
        await page.goto(`${site.origin}/settings/account`)
        const accounts = page.getByRole("list", { name: "Manage accounts" })
        const row = accounts.getByRole("listitem")
        const signOut = row.getByRole("button", { name: /sign out/iu })
        await signOut.waitFor()
        expect(await page.locator("html").getAttribute("data-mode")).toBe(mode)
        const dark = mode === "dark"
        const inputBackground = dark
          ? "oklab(1 0 0 / 0.045)"
          : "rgba(0, 0, 0, 0)"
        const inputBorder = dark ? "oklch(1 0 0 / 0.15)" : "oklch(0.922 0 0)"
        const avatarBorder = dark ? "oklch(1 0 0 / 0.1)" : "oklch(0.922 0 0)"
        const profile = page.getByRole("form", { name: "User profile" })
        const email = page.getByRole("form", { name: "Change email" })
        const username = profile.getByRole("textbox", {
          name: "Username",
          exact: true
        })
        expect(await username.inputValue()).toBe("fixture.account")
        expect
          .soft(await username.locator("xpath=ancestor::label[1]").innerText())
          .toBe("Username")

        const checkInput = async (input: Locator) => {
          expect
            .soft(
              await styles(input, [
                "background-color",
                "border-color",
                "height",
                "padding",
                "font-size",
                "font-weight",
                "border-radius",
                "box-shadow"
              ])
            )
            .toEqual([
              inputBackground,
              inputBorder,
              "32px",
              "4px 10px",
              width < 768 ? "16px" : "14px",
              "400",
              "10px",
              "none"
            ])
        }
        await checkInput(
          profile.getByRole("textbox", { name: "Name", exact: true })
        )
        await checkInput(username)
        await checkInput(
          email.getByRole("textbox", { name: "Email", exact: true })
        )

        const checkButton = async (button: Locator) => {
          expect
            .soft(
              await styles(button, [
                "height",
                "padding",
                "font-size",
                "font-weight",
                "line-height",
                "border-radius",
                "column-gap"
              ])
            )
            .toEqual([
              "28px",
              "0px 10px",
              "12.8px",
              "500",
              "18.2857px",
              "8px",
              "4px"
            ])
        }
        await checkButton(
          profile.getByRole("button", { name: /save changes/iu })
        )
        await checkButton(
          profile.getByRole("button", { name: /change avatar/iu })
        )
        await checkButton(email.getByRole("button", { name: /update email/iu }))
        await checkButton(signOut)
        expect
          .soft(
            await styles(signOut, [
              "background-color",
              "border-color",
              "box-shadow"
            ])
          )
          .toEqual([
            dark ? inputBackground : "oklch(1 0 0)",
            dark ? inputBorder : avatarBorder,
            "none"
          ])
        expect
          .soft(
            await signOut.evaluate((button) => {
              const svg = button.querySelector("svg")
              return (
                svg && {
                  first: button.firstElementChild === svg,
                  width: getComputedStyle(svg).width,
                  height: getComputedStyle(svg).height,
                  hidden: svg.getAttribute("aria-hidden"),
                  paths: Array.from(svg.querySelectorAll("path"), (path) =>
                    path.getAttribute("d")
                  )
                }
              )
            })
          )
          .toEqual({
            first: true,
            width: "14px",
            height: "14px",
            hidden: "true",
            paths: [
              "m16 17 5-5-5-5",
              "M21 12H9",
              "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"
            ]
          })

        expect
          .soft(
            await styles(
              accounts.locator('xpath=ancestor::*[@data-slot="card"][1]'),
              ["padding"]
            )
          )
          .toEqual(["0px"])
        expect
          .soft(await styles(accounts.locator(".."), ["padding"]))
          .toEqual(["0px"])
        expect.soft(await styles(accounts, ["padding"])).toEqual(["0px"])
        expect
          .soft(
            await styles(row, [
              "padding",
              "column-gap",
              "border-width",
              "height"
            ])
          )
          .toEqual(["10px 12px", "10px", "1px", "55.5px"])
        expect
          .soft(
            await styles(row.locator(":scope > :first-child"), [
              "padding",
              "column-gap"
            ])
          )
          .toEqual(["0px", "8px"])

        const checkAvatar = async (fallback: Locator, size: string) => {
          expect
            .soft(await styles(fallback, ["font-size", "color"]))
            .toEqual(["14px", dark ? "oklch(0.708 0 0)" : "oklch(0.556 0 0)"])
          const avatar = fallback.locator("..")
          expect
            .soft(await styles(avatar, ["width", "height"]))
            .toEqual([size, size])
          expect
            .soft(
              await styles(
                avatar,
                ["border-width", "border-color", "mix-blend-mode", "content"],
                "::after"
              )
            )
            .toEqual(["1px", avatarBorder, dark ? "lighten" : "darken", '""'])
        }
        await checkAvatar(profile.locator('[role="img"]'), "48px")
        await checkAvatar(row.locator('[role="img"]'), "32px")

        await email
          .getByRole("textbox", { name: "Email", exact: true })
          .fill("nova-controls@example.test")
        await email.getByRole("button", { name: /update email/iu }).click()
        const otp = email.locator('input[name="otp"]')
        await otp.waitFor()
        await checkInput(otp)
        await checkButton(email.getByRole("button", { name: /verify code/iu }))
        await checkButton(email.getByRole("button", { name: /cancel/iu }))
        await email.getByRole("button", { name: /cancel/iu }).click()
        expect(
          await email
            .getByRole("textbox", { name: "Email", exact: true })
            .inputValue()
        ).toBe(fixture.email)

        expect(
          (
            await page.request.post(`${site.origin}/api/auth/sign-up/email`, {
              headers,
              data: {
                name: "Second Account",
                username: "second.account",
                email: "nova-second@example.test",
                password: "synthetic-second-password"
              }
            })
          ).status()
        ).toBe(200)
        await page.reload()
        const options = accounts.getByRole("button", { name: /options for/iu })
        await options.waitFor()
        const rows = await accounts.getByRole("listitem").all()
        expect(rows).toHaveLength(2)
        const first = await rows[0]?.boundingBox()
        const second = await rows[1]?.boundingBox()
        if (!first || !second)
          throw new Error("Expected two visible account rows")
        expect.soft(second.y - (first.y + first.height)).toBe(17)
        expect
          .soft(
            await options.evaluate((button) => {
              const svg = button.querySelector("svg")
              return (
                svg && {
                  width: getComputedStyle(svg).width,
                  circles: Array.from(
                    svg.querySelectorAll("circle"),
                    (circle) => [
                      circle.getAttribute("cx"),
                      circle.getAttribute("cy"),
                      circle.getAttribute("r")
                    ]
                  )
                }
              )
            })
          )
          .toEqual({
            width: "16px",
            circles: [
              ["12", "12", "1"],
              ["19", "12", "1"],
              ["5", "12", "1"]
            ]
          })
      } finally {
        await browser.close()
      }
    } finally {
      await site.close()
    }
  },
  30_000
)
