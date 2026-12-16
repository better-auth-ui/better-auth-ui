import { Array } from "effect"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const output = new URL("../.test-output/storybook-parity/", import.meta.url)
await mkdir(output, { recursive: true })
const path = (name: string) => fileURLToPath(new URL(name, output))
const stories = {
  shadcn:
    "http://127.0.0.1:6006/iframe.html?id=shadcn-ui-components-auth--sign-in-preview",
  effect:
    "http://127.0.0.1:3001/storybook/effect-ui-kit/iframe.html?id=effect-ui-kit-authentication--sign-in"
}
const executablePath = process.env["CHROMIUM_PATH"]
const browser = await chromium.launch({
  ...(executablePath && { executablePath }),
  args: ["--disable-gpu"]
})
const rows: {
  size: string
  mode: string
  state: string
  changedPixels: number | null
}[] = []
try {
  for (const [size, viewport] of Object.entries({
    desktop: { width: 1280, height: 900 },
    mobile: { width: 375, height: 812 }
  })) {
    for (const mode of ["light", "dark"] as const) {
      const prefix = `${size}-${mode}`
      for (const [kit, story] of Object.entries(stories)) {
        const page = await browser.newPage({
          viewport,
          colorScheme: mode,
          deviceScaleFactor: 1,
          locale: "en-US"
        })
        try {
          // `embed=true` suppresses the shadcn story's interactive play function.
          await page.goto(
            `${story}&viewMode=story&globals=mode:${mode}&embed=true`,
            { waitUntil: "networkidle" }
          )
          const email = page.getByLabel("Email", { exact: true })
          const password = page.getByLabel("Password", { exact: true })
          const submit = page.getByRole("button", {
            name: "Sign In",
            exact: true
          })
          const card = page.locator('[data-slot="card"]')
          await email.waitFor()
          const input = () =>
            email.evaluate((field: HTMLInputElement) => ({
              focused: document.activeElement === field,
              valueMissing: field.validity.valueMissing,
              validationMessage: field.validationMessage
            }))
          assert.equal((await input()).valueMissing, true)
          const capture = async (state: string) => {
            await page.mouse.move(0, 0)
            await card.evaluate(async (element) => {
              const view = element.ownerDocument.defaultView ?? window
              await document.fonts.ready
              const nextFrame = () =>
                new Promise<void>((resolve) => {
                  view.requestAnimationFrame(() => {
                    resolve()
                  })
                })
              await nextFrame()
              // Include transitions on pseudo-elements and ancestors (e.g.
              // the card's focus ring), then let Chromium commit the frame.
              await Promise.allSettled(
                document
                  .getAnimations()
                  .filter((animation) => animation instanceof CSSTransition)
                  .map((animation) => animation.finished)
              )
              await nextFrame()
              await nextFrame()
            })
            await card.screenshot({
              path: path(`${prefix}-${state}-${kit}.png`),
              animations: "disabled",
              caret: "hide"
            })
          }
          await capture("ready")
          await submit.click()
          assert.deepEqual(await input(), {
            focused: true,
            valueMissing: true,
            validationMessage: "Please fill out this field."
          })
          // The native popup animates outside the page; measure its text and
          // focus above, then compare the focused card on a fresh story.
          await page.reload({ waitUntil: "networkidle" })
          await email.focus()
          await capture("required")
          await card
            .locator('[data-slot="input-group-addon"]')
            .click({ position: { x: 1, y: 1 } })
          assert.equal(
            await password.evaluate(
              (field) => document.activeElement === field
            ),
            true
          )
          await email.fill("invalid-email")
          await page
            .getByText("Please enter a valid email address", { exact: true })
            .waitFor()
          await password.focus()
          await capture("invalid")
          await email.fill("synthetic@example.test")
          await submit.click()
          assert.equal(
            await password.evaluate(
              (field) => document.activeElement === field
            ),
            true
          )
          await password.fill("x")
          await page
            .getByText("Must be at least 8 characters", { exact: true })
            .waitFor()
        } finally {
          await page.close()
        }
      }
      for (const state of ["ready", "required", "invalid"]) {
        const key = `${prefix}-${state}`
        const a = path(`${key}-shadcn.png`)
        const b = path(`${key}-effect.png`)
        const sizes = spawnSync(
          "magick",
          ["identify", "-format", "%wx%h\n", a, b],
          { encoding: "utf8" }
        )
        assert.equal(sizes.status, 0, sizes.stderr)
        const [first, second] = sizes.stdout.trim().split("\n")
        if (first !== second) {
          rows.push({ size, mode, state, changedPixels: null })
          continue
        }
        const diff = spawnSync(
          "magick",
          [
            a,
            b,
            "-alpha",
            "off",
            "-compose",
            "difference",
            "-composite",
            "-separate",
            "-evaluate-sequence",
            "max",
            "-threshold",
            "0",
            "-write",
            path(`${key}-diff.png`),
            "-precision",
            "16",
            "-format",
            "%[fx:mean*w*h]",
            "info:"
          ],
          { encoding: "utf8" }
        )
        assert.equal(diff.status, 0, diff.stderr)
        rows.push({
          size,
          mode,
          state,
          changedPixels: Math.round(globalThis.Number(diff.stdout.trim()))
        })
      }
    }
  }
  await writeFile(
    path("report.json"),
    `${JSON.stringify({ chromium: browser.version(), rows }, null, 2)}\n`
  )
  console.info(JSON.stringify(rows))
  assert.ok(
    Array.every(rows, ({ changedPixels }) => changedPixels === 0),
    "Storybook screenshots still differ; see report.json"
  )
} finally {
  await browser.close()
}
