import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { chromium, type Locator } from "playwright"
import { build } from "vite"
import { expect, test } from "vitest"

const entry = fileURLToPath(
  new URL("virtual-grants-fixture.js", import.meta.url)
)

async function browserFixture(styled = false) {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      write: false,
      lib: { entry, name: "GrantsFixture", formats: ["iife"] }
    },
    plugins: [
      ...(styled ? [tailwindcss()] : []),
      {
        name: "local-grants-fixture",
        resolveId(id) {
          return id === entry ? entry : null
        },
        load(id) {
          if (id !== entry) return null
          return `
        ${styled ? "import css from './styles.css?inline'; document.head.appendChild(document.createElement('style')).textContent = css;" : ""}
        import { agentAuthorizationsAdapter as storyAdapter } from './stories/agent-auth/adapter.ts'
        import { makeAgentAuthorizations } from './components/auth/agent-auth/agent-authorizations.ts'
        import { BrowserHost as Host } from 'effect/ui/html'
        import { Effect as Fx } from 'effect'
        import { agentAuthPlugin as configure } from '@better-auth-ui/core/plugins/agent-auth'
        const log = window.calls = []
        const mode = document.body.dataset.mode
        const row = (id, mode, hostName) => ({ id, name:id, mode, hostName, hostId:'local-host', grants: ['active','pending','denied','revoked'].map(status => ({ capability:'demo.'+status, description:'Permission '+status, status })) })
        const rows = [row('first', 'autonomous', 'Local display name'), row('second', 'delegated')]
        const adapter = {
          async listAgents(signal) {
            if (mode === 'identity') {
              const owner = window.owner;
              window.signals.push(signal);
              log.push(['list', owner]);
              await new Promise(resolve => window.reads.push(resolve));
              return [row('agent-'+owner,'delegated')];
            }
            log.push(['list', signal instanceof AbortSignal]);
            if (mode === 'error') throw Error('synthetic');
            if (log.length === 1) await new Promise(resolve => window.finishRead = resolve);
            return mode === 'empty' ? [] : rows
          },
          async revoke(id, caps) {
            log.push([id, caps]);
            await new Promise(resolve => window.finishRevoke = resolve);
            if (log.length === 2) throw Error('synthetic');
            rows[1].grants[0].status = 'revoked'
          }
        }
        const selected = mode === 'layout' ? { ...storyAdapter, revoke: async (id, caps) => log.push([id, caps]) } : adapter
        const view = makeAgentAuthorizations(configure({adapter:selected, localization:{agents:'Local grants'}}))
        window.signals = []; window.reads = [];
        Fx.runFork(Fx.scoped(Fx.gen(function*(){
          const root = yield* Host.mountEffect(view, mode === 'identity' ? {} : {userId:'confirmed'}, document.querySelector('main'));
          window.switchOwner = userId => { window.owner = userId; root.setProps({userId}) };
          yield* Fx.never
        })))
      `
        }
      }
    ]
  })
  if (!globalThis.Array.isArray(result) || !result[0])
    throw new Error("Missing browser bundle")
  return result[0].output[0].code
}

test("lists provider grants, confirms only the selected grant and refreshes only after success", async () => {
  const script = await browserFixture()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.route("**/*", (route) => route.abort())
    for (const mode of ["error", "empty", "rows"]) {
      await page.goto("about:blank")
      await page.setContent(`<body data-mode="${mode}"><main></main></body>`)
      await page.addScriptTag({ content: script })
      await page.getByRole("heading", { name: "Local grants" }).waitFor()
      const empty = page.getByText("No agents have access to your account.")
      if (mode === "error") await page.getByRole("alert").waitFor()
      expect(await empty.count()).toBe(0)
      if (mode === "error") continue
      await page.evaluate("window.finishRead()")
      if (mode === "empty") {
        await empty.waitFor()
        continue
      }
      for (const name of [
        "first",
        "second",
        "Local display name",
        "local-host",
        "Autonomous agent",
        "Delegated agent",
        "Permission pending",
        "Active",
        "Denied",
        "Pending",
        "Revoked"
      ])
        await page.getByText(name, { exact: true }).first().waitFor()
      const trigger = page
        .getByRole("button", { name: "Revoke demo.active" })
        .last()
      expect(await page.getByRole("button").count()).toBe(2)
      await trigger.click()
      const dialog = page.getByRole("alertdialog", {
        name: "Revoke capability?"
      })
      await dialog.getByText("demo.active", { exact: true }).waitFor()
      await dialog.getByRole("button", { name: "Cancel" }).click()
      expect(await dialog.count()).toBe(0)
      expect(await page.evaluate("window.calls")).toStrictEqual([
        ["list", true]
      ])
      await trigger.click()
      const confirm = dialog.getByRole("button", { name: "Revoke capability" })
      await confirm.click()
      expect(
        await dialog.getByRole("button", { name: "Cancel" }).isDisabled()
      ).toBe(true)
      await page.keyboard.press("Escape")
      await page.evaluate("window.finishRevoke()")
      await dialog.getByRole("alert").waitFor()
      expect(await page.evaluate("window.calls")).toStrictEqual([
        ["list", true],
        ["second", ["demo.active"]]
      ])
      await confirm.click()
      await page.evaluate("window.finishRevoke()")
      await dialog.waitFor({ state: "detached" })
      await page.getByText("first", { exact: true }).waitFor()
      expect(
        await page.getByRole("button", { name: "Revoke demo.active" }).count()
      ).toBe(1)
      expect(await page.evaluate("window.calls")).toStrictEqual([
        ["list", true],
        ["second", ["demo.active"]],
        ["second", ["demo.active"]],
        ["list", true]
      ])
    }
  } finally {
    await browser.close()
  }
}, 30_000)

test("scopes pending reads, rows and revoke confirmations to the confirmed identity", async () => {
  const script = await browserFixture()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.route("**/*", (route) => route.abort())
    await page.setContent('<body data-mode="identity"><main></main></body>')
    await page.addScriptTag({ content: script })
    const heading = page.getByRole("heading", { name: "Local grants" })
    const loading = page.locator('[aria-busy="true"]')
    const calls = () => page.evaluate("window.calls")
    await heading.waitFor()
    await loading.waitFor({ state: "attached" })
    expect(await calls()).toStrictEqual([])
    await page.evaluate("window.switchOwner(null)")
    await loading.waitFor({ state: "attached" })
    expect(await calls()).toStrictEqual([])
    await page.evaluate("window.switchOwner('alpha')")
    await expect.poll(calls).toEqual([["list", "alpha"]])
    await page.evaluate("window.switchOwner('beta')")
    await expect.poll(calls).toEqual([
      ["list", "alpha"],
      ["list", "beta"]
    ])
    expect(await page.evaluate("window.signals[0].aborted")).toBe(true)
    await page.evaluate("window.reads[1]()")
    await page.getByText("agent-beta", { exact: true }).waitFor()
    await page.evaluate("window.reads[0]()")
    const trigger = page.getByRole("button", { name: "Revoke demo.active" })
    const dialog = page.getByRole("alertdialog")
    await trigger.click()
    await dialog.waitFor()
    expect(await page.getByText("agent-alpha", { exact: true }).count()).toBe(0)
    const confirm = dialog.getByRole("button", { name: "Revoke capability" })
    await confirm.evaluate((el) => {
      Object.assign(window, { oldConfirm: el })
    })
    await page.evaluate("window.switchOwner('gamma')")
    await dialog.waitFor({ state: "detached" })
    await loading.waitFor({ state: "attached" })
    expect(await page.getByText("agent-beta", { exact: true }).count()).toBe(0)
    await page.evaluate("window.oldConfirm.click(); window.reads[2]()")
    await page.getByText("agent-gamma", { exact: true }).waitFor()
    await trigger.click()
    await confirm.click()
    await page.evaluate("window.switchOwner(null)")
    await dialog.waitFor({ state: "detached" })
    await loading.waitFor({ state: "attached" })
    expect(await page.getByText("agent-gamma", { exact: true }).count()).toBe(0)
    await page.evaluate("window.finishRevoke()")
    await page.evaluate(
      "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))"
    )
    expect(await calls()).toStrictEqual([
      ["list", "alpha"],
      ["list", "beta"],
      ["list", "gamma"],
      ["agent-gamma", ["demo.active"]]
    ])
    expect(await page.getByRole("button").count()).toBe(0)
  } finally {
    await browser.close()
  }
}, 30_000)

const focused = (locator: Locator) =>
  locator.evaluate((el) => el === document.activeElement)

test.each([390, 1280])(
  "matches the responsive grants dialog and contains keyboard focus at %ipx",
  async (width) => {
    const script = await browserFixture(true)
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      await page.route("**/*", (route) => route.abort())
      await page.setContent(
        '<!doctype html><body data-mode="layout" class="p-6"><main class="mx-auto w-full max-w-2xl"></main></body>'
      )
      await page.addScriptTag({ content: script })
      const trigger = page.getByRole("button", { name: "Revoke calendar.read" })
      await trigger.waitFor()
      await page.evaluate(() => document.fonts.ready)
      const badge = page.getByText("Delegated agent", { exact: true })
      const badgeSize = await badge.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const box = el.getBoundingClientRect()
        return {
          width: box.width,
          height: box.height,
          extraWidth: box.width - range.getBoundingClientRect().width,
          whiteSpace: getComputedStyle(el).whiteSpace
        }
      })
      const description = page.getByText("Read upcoming calendar events", {
        exact: true
      })
      const rowText = await description.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
        overflow: getComputedStyle(el).textOverflow
      }))
      await page.keyboard.press("Tab")
      expect(await focused(trigger)).toBe(true)
      await page.keyboard.press("Enter")
      const dialog = page.getByRole("alertdialog", {
        name: "Revoke capability?"
      })
      await dialog.waitFor()
      const geometry = await dialog.evaluate((el) => {
        const box = el.getBoundingClientRect()
        const title = el.querySelector("h3")?.getBoundingClientRect()
        const media = el
          .querySelector("svg")
          ?.parentElement?.getBoundingClientRect()
        if (!title || !media) throw new Error("Missing confirmation header")
        return {
          width: box.width,
          centerOffsetX: title.x + title.width / 2 - media.x - media.width / 2,
          iconToTitleX: title.x - media.x,
          iconToTitleY: title.y - media.y,
          overflow: el.scrollWidth - el.clientWidth
        }
      })
      expect(rowText.content > rowText.width).toBe(width === 390)
      expect(badgeSize.width).toBeCloseTo(110.94, 0)
      expect.soft(badgeSize.extraWidth).toBeCloseTo(18, 0)
      expect.soft(badgeSize.whiteSpace).toBe("nowrap")
      expect.soft(badgeSize.height).toBe(20)
      expect.soft(geometry.width).toBe(width === 390 ? 320 : 384)
      expect
        .soft(
          width === 390 ? geometry.iconToTitleY > 40 : geometry.iconToTitleY
        )
        .toBe(width === 390 ? true : 0)
      const centered = expect.closeTo(0, 0)
      expect
        .soft(width === 390 ? geometry.centerOffsetX : geometry.iconToTitleX)
        .toEqual(width === 390 ? centered : 56)
      expect(geometry.overflow).toBe(0)
      expect(rowText.overflow).toBe("ellipsis")
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBe(width)
      expect(await dialog.innerText()).toContain(
        "The agent will immediately lose this capability."
      )
      expect(await dialog.locator("code").innerText()).toBe("calendar.read")
      const cancel = dialog.getByRole("button", { name: "Cancel" })
      const confirm = dialog.getByRole("button", { name: "Revoke capability" })
      expect.soft(await focused(cancel)).toBe(true)
      for (const [key, next] of [
        ["Tab", confirm],
        ["Tab", cancel],
        ["Shift+Tab", confirm],
        ["Shift+Tab", cancel]
      ] as const) {
        await page.keyboard.press(key)
        expect.soft(await focused(next)).toBe(true)
      }
      await page.keyboard.press("Escape")
      await dialog.waitFor({ state: "detached" })
      expect(await focused(trigger)).toBe(true)
      expect(await page.evaluate("window.calls")).toStrictEqual([])
      await page.keyboard.press("Enter")
      await dialog.waitFor()
      await page.keyboard.press("Tab")
      await page.keyboard.press("Enter")
      await dialog.waitFor({ state: "detached" })
      expect(await page.evaluate("window.calls")).toStrictEqual([
        ["agent_storybook", ["calendar.read"]]
      ])
    } finally {
      await browser.close()
    }
  },
  30_000
)
