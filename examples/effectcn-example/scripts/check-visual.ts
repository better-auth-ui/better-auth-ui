import { Array } from "effect"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { chromium } from "playwright"

const output = new URL("../.test-output/sign-in-parity/", import.meta.url)
const artifact = (name: string) => fileURLToPath(new URL(name, output))
await mkdir(output, { recursive: true })

const executablePath = process.env["CHROMIUM_PATH"]
const browser = await chromium.launch(executablePath ? { executablePath } : {})

type Measurement = {
  font: string
  card: { x: number; y: number; width: number; height: number } | null
}

type Comparison = {
  size: string
  viewport: { width: number; height: number }
  theme: string
  state: string
  changedPixels: number
  react: Measurement
  effect: Measurement
}

const rows: Comparison[] = []
const report = { chromium: browser.version(), dpr: 1, rows }

try {
  for (const [size, viewport] of Object.entries({
    desktop: { width: 1280, height: 800 },
    mobile: { width: 375, height: 812 }
  })) {
    for (const theme of ["light", "dark"] as const) {
      const measurements: Partial<
        globalThis.Record<"react" | "effect", Measurement>
      > = {}
      for (const [app, port] of [
        ["react", 3000],
        ["effect", 3100]
      ] as const) {
        const context = await browser.newContext({
          viewport,
          colorScheme: theme,
          deviceScaleFactor: 1
        })
        try {
          if (app === "react") {
            await context.route("**/*", async (route) => {
              const { origin, pathname } = new URL(route.request().url())
              if (origin !== "http://127.0.0.1:3000") {
                await route.abort()
              } else if (pathname === "/api/auth/get-session") {
                await route.fulfill({ status: 200, json: null })
              } else if (pathname.startsWith("/api/auth/")) {
                await route.abort()
              } else {
                await route.continue()
              }
            })
          }
          const page = await context.newPage()
          await page.addInitScript((value) => {
            localStorage.setItem("theme", value)
          }, theme)
          const response = await page.goto(
            `http://127.0.0.1:${globalThis.String(port)}/auth/sign-in`
          )
          assert.equal(response?.status(), 200)
          const email = page.getByLabel("Username", { exact: true })
          assert.equal(
            await email.getAttribute("placeholder"),
            "Username or email"
          )
          const password = page.getByLabel("Password", { exact: true })
          const submit = page.getByRole("button", {
            name: "Sign In",
            exact: true
          })
          await email.waitFor()
          if (app === "react") {
            // The SSR input is initially visible but typing before hydration is lost.
            await page.waitForFunction(() =>
              Object.keys(
                document.querySelector('input[name="identifier"]') ?? {}
              ).some((key) => key.startsWith("__reactProps"))
            )
          }
          await page.waitForFunction(
            (dark) =>
              document.documentElement.classList.contains("dark") === dark,
            theme === "dark"
          )
          const font = await page.evaluate(async () => {
            await document.fonts.ready
            return getComputedStyle(document.body).fontFamily
          })
          const snap = (state: string) =>
            page.screenshot({
              path: artifact(`${size}-${theme}-${state}-${app}.png`),
              animations: "disabled",
              caret: "hide"
            })
          measurements[app] = {
            font,
            card: await page.locator('[data-slot="card"]').first().boundingBox()
          }
          await snap("ready")
          await email.focus()
          assert.equal(
            await email.evaluate((field) => field === document.activeElement),
            true
          )
          await snap("focus")
          await email.fill("synthetic@example.test")
          await password.fill("incorrect-synthetic-password")
          const requested = page.waitForRequest(
            (request) =>
              new URL(request.url()).pathname === "/api/auth/sign-in/email",
            { timeout: 5000 }
          )
          const release = Promise.withResolvers<undefined>()
          await page.route("**/api/auth/sign-in/email", async (route) => {
            await release.promise
            if (app === "effect") {
              await route.continue()
            } else {
              await route.fulfill({
                status: 401,
                json: {
                  code: "INVALID_EMAIL_OR_PASSWORD",
                  message: "Invalid email or password"
                }
              })
            }
          })
          await submit.click()
          await requested
          const pendingButton = page.locator(
            'button[type="submit"][aria-busy="true"]'
          )
          await pendingButton.waitFor()
          assert.equal(await pendingButton.isDisabled(), true)
          assert.equal(await password.getAttribute("type"), "password")
          await snap("pending")
          release.resolve(undefined)
          await page
            .getByText("Invalid email or password", { exact: true })
            .waitFor()
          await snap("error")
        } finally {
          await context.close()
        }
      }
      const { react, effect } = measurements
      assert.ok(react && effect, "missing measurements")
      assert.equal(
        react.font,
        effect.font,
        "comparison must use the same CSS font family"
      )
      for (const state of ["ready", "focus", "pending", "error"]) {
        const prefix = `${size}-${theme}-${state}`
        const compared = spawnSync(
          "magick",
          [
            artifact(`${prefix}-react.png`),
            artifact(`${prefix}-effect.png`),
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
            artifact(`${prefix}-diff.png`),
            "-precision",
            "16",
            "-format",
            "%[fx:mean*w*h]",
            "info:"
          ],
          { encoding: "utf8" }
        )
        if (compared.error) throw compared.error
        assert.equal(compared.status, 0, compared.stderr)
        // A white pixel represents at least one changed RGB channel.
        const changedPixels = Math.round(
          globalThis.Number(compared.stdout.trim())
        )
        assert.ok(
          compared.stdout.trim() &&
            changedPixels >= 0 &&
            changedPixels <= viewport.width * viewport.height,
          "expected a valid pixel count"
        )
        report.rows.push({
          size,
          viewport,
          theme,
          state,
          changedPixels,
          react,
          effect
        })
      }
    }
  }
  await writeFile(
    artifact("report.json"),
    `${JSON.stringify(report, null, 2)}\n`
  )
  console.info(
    JSON.stringify({
      directory: fileURLToPath(output),
      sets: report.rows.length,
      changedPixels: Array.map(
        report.rows,
        ({ changedPixels }) => changedPixels
      )
    })
  )
} finally {
  await browser.close()
}
