import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { chromium } from "playwright"
import { expect, test } from "vitest"
import { ZaidanStory } from "../src/components/zaidan-story"

const storyId = "effect-ui-api-key--api-keys-preview"
const basePath = "/storybook/effect-ui-kit"
const origin = "http://preview.local"

test("manager opens Create on an empty card; the guide opens the populated card", async () => {
  const directory = await mkdtemp(join(tmpdir(), "key-settings-preview-"))
  try {
    execFileSync(
      "bun",
      [
        "--no-env-file",
        "x",
        "--no-install",
        "storybook",
        "build",
        "--output-dir",
        directory
      ],
      {
        cwd: new URL("../../../examples/effectcn-example/", import.meta.url),
        env: { ...process.env, STORYBOOK_BASE_PATH: `${basePath}/` },
        stdio: "pipe"
      }
    )
    const executablePath =
      process.env["CHROMIUM_PATH"] ??
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined)
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        viewport: { width: 375, height: 720 }
      })
      page.setDefaultTimeout(5000)
      const guide = await readFile(
        new URL(
          "../content/docs/effectcn/plugins/api-key.mdx",
          import.meta.url
        ),
        "utf8"
      )
      const embed = /<ZaidanStory\s+[^>]+\/>/u.exec(guide)?.[0] ?? ""
      const attrs = Object.fromEntries(
        Array.from(
          embed.matchAll(/(\w+)="([^"]*)"/gu),
          (m) => [m[1] ?? "", m[2] ?? ""] as const
        )
      )
      const markup = {
        guide: renderToStaticMarkup(
          createElement(ZaidanStory, {
            ...attrs,
            storyId: attrs["storyId"] ?? ""
          })
        ),
        baseline: renderToStaticMarkup(
          createElement(ZaidanStory, { storyId, basePath })
        )
      }
      const unexpected: string[] = []
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url())
        if (url.origin === origin && url.pathname === "/guide")
          return route.fulfill({
            contentType: "text/html",
            body: markup.guide
          })
        if (url.origin === origin && url.pathname === "/baseline")
          return route.fulfill({
            contentType: "text/html",
            body: markup.baseline
          })
        if (url.origin === origin && url.pathname.startsWith(`${basePath}/`)) {
          const relative = url.pathname.slice(basePath.length + 1)
          const file = join(
            directory,
            relative === "iframe" ? "iframe.html" : relative || "index.html"
          )
          if (existsSync(file)) return route.fulfill({ path: file })
        }
        unexpected.push(url.pathname)
        return route.abort()
      })
      await page.goto(`${origin}/baseline`)
      expect(await page.locator("iframe").getAttribute("src")).toBe(
        `${basePath}/iframe?id=${storyId}&viewMode=story`
      )
      await page.goto(`${origin}${basePath}/?path=/story/${storyId}`)
      const manager = page.frameLocator("#storybook-preview-iframe")
      const dialog = manager.locator('role=dialog[name="Create API key"i]')
      await dialog.locator('role=button[name="Cancel"i]').click()
      await manager.locator('text="No API keys"').waitFor()
      const triggers = manager.locator("role=button[name=/^Create API key/u]")
      expect(await triggers.count()).toBe(2)
      expect(
        await manager
          .locator("role=button[name=/Edit API key|Delete API key/u]")
          .count()
      ).toBe(0)
      for (const trigger of await triggers.all()) {
        await trigger.click()
        await dialog.locator('role=button[name="Cancel"i]').click()
      }
      await page.reload()
      await dialog.waitFor()
      await page.goto(`${origin}/guide`)
      const guideUrl = await page.locator("iframe").getAttribute("src")
      expect(guideUrl).toBe(
        `${basePath}/iframe?id=${storyId}&viewMode=story&args=scenario%3Apopulated`
      )
      const embedded = page.frameLocator("iframe")
      await embedded
        .locator("role=listitem")
        .first()
        .locator('text="Production"')
        .waitFor()
      await embedded.locator('role=button[name="Create API key"s]').click()
      await embedded
        .locator("role=dialog")
        .locator('role=button[name="Cancel"i]')
        .click()
      await page.reload()
      await embedded
        .locator("role=listitem")
        .last()
        .locator('text="Staging"')
        .waitFor()
      expect(await embedded.locator("role=dialog").count()).toBe(0)
      // Exercise the same docs URL directly so viewport widths refer to the card's frame.
      await page.goto(`${origin}${guideUrl}`)
      const production = page.locator("role=listitem").first()
      await production.locator('text="Production"').waitFor()
      await production.locator("text=/^Expires /u").waitFor()
      await page
        .locator("role=listitem")
        .last()
        .getByText("Never expires")
        .waitFor()
      expect(await page.locator("role=dialog").count()).toBe(0)
      for (const [width, expectedWidth] of [
        [686, 606],
        [654, 574],
        [356, 324],
        [340, 308]
      ] as const) {
        await page.setViewportSize({ width, height: 720 })
        const card = page.locator('[data-slot="card"]')
        const listBounds = await card.boundingBox()
        expect(listBounds?.width).toBe(expectedWidth)
        expect(listBounds?.height).toBeCloseTo(
          expectedWidth <= 324 ? 460.5 : 384.5,
          0
        )
        for (const row of await page.locator("role=listitem").all()) {
          const geometry = await row.evaluate((el) => {
            const buttons = [...el.querySelectorAll("button")].map((b) =>
              b.getBoundingClientRect()
            )
            const text = [...el.querySelectorAll("p,code")].flatMap((node) => {
              const range = document.createRange()
              range.selectNodeContents(node)
              return Array.from(range.getClientRects())
            })
            const first = buttons[0],
              second = buttons[1]
            if (!first || !second) throw new Error("Missing row actions")
            return {
              separate:
                first.right <= second.left &&
                text.every((t) =>
                  buttons.every(
                    (b) =>
                      b.right <= t.left ||
                      b.left >= t.right ||
                      b.bottom <= t.top ||
                      b.top >= t.bottom
                  )
                ),
              below: first.top >= Math.max(...text.map((t) => t.bottom)),
              maskFits: text.every(
                (t) =>
                  t.right <= el.getBoundingClientRect().right &&
                  t.left >= el.getBoundingClientRect().left
              )
            }
          })
          expect(geometry).toStrictEqual({
            separate: true,
            below: expectedWidth <= 324,
            maskFits: true
          })
        }
        const createButton = page.locator('role=button[name="Create API key"s]')
        const sortBox = await page.getByLabel("Sort by").boundingBox()
        const createBox = await createButton.boundingBox()
        expect(sortBox?.height).toBe(32)
        expect(Math.abs((sortBox?.width ?? 0) - 91.8)).toBeLessThan(4)
        expect(createBox?.height).toBe(28)
        expect(Math.abs((createBox?.width ?? 0) - 111.8)).toBeLessThan(4)
        await createButton.click()
        const creator = page.locator('role=dialog[name="Create API key"i]')
        const creatorBox = await creator.boundingBox()
        expect(creatorBox?.width).toBe(Math.min(width - 32, 384))
        const primary = await creator
          .locator('role=button[name="Create API key"i]')
          .boundingBox()
        const secondary = await creator
          .locator('role=button[name="Cancel"i]')
          .boundingBox()
        if (!primary || !secondary) throw new Error("Missing creator actions")
        expect(primary.y < secondary.y).toBe(width < 640)
        await creator.locator('role=button[name="Close"i]').click()
        const item = page.locator("role=listitem").first()
        expect(
          await item
            .locator("code")
            .evaluate((el) => getComputedStyle(el).fontSize)
        ).toBe("14px")
        expect(await item.locator('svg[aria-hidden="true"]').count()).toBe(3)
        await item.locator('role=button[name="Edit API key"i]').click()
        const edit = page.locator('role=dialog[name="Edit API key"i]')
        expect((await edit.boundingBox())?.width).toBe(
          Math.min(384, width - 32)
        )
        await edit.locator('role=button[name="Close"s]').click()
        await item.locator('role=button[name="Delete API key"i]').click()
        const confirm = page.locator("role=alertdialog")
        expect(await confirm.locator("role=textbox").isDisabled()).toBe(true)
        const cancel = confirm.locator('role=button[name="Cancel"i]')
        expect(
          await cancel.evaluate((button) => button === document.activeElement)
        ).toBe(true)
        await cancel.click()
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth
          )
        ).toBe(true)
      }
      await page.getByLabel("Sort by").selectOption("name:asc")
      await page
        .locator("role=listitem")
        .first()
        .getByText("Production")
        .waitFor()
      await page.getByLabel("Sort by").selectOption("name:desc")
      await page.locator("role=listitem").first().getByText("Staging").waitFor()
      await page.locator('role=button[name="Create API key"s]').click()
      const create = page.locator('role=dialog[name="Create API key"i]')
      await create.getByLabel("Name").fill("Sample reporting")
      await create.locator('role=button[name="Create API key"i]').click()
      const reveal = page.locator('role=dialog[name="New API key"i]')
      await reveal.waitFor()
      expect(await reveal.getByLabel("Issued API key").count()).toBe(0)
      await reveal.locator('role=button[name="Reveal key"i]').click()
      expect(
        await reveal
          .getByLabel("Issued API key")
          .evaluate(
            (el) => el instanceof HTMLInputElement && el.value.length > 0
          )
      ).toBe(true)
      await page.keyboard.press("Escape")
      await reveal.waitFor({ state: "detached" })
      const row = page
        .locator("role=listitem")
        .filter({ hasText: "Sample reporting" })
      await row.waitFor()
      expect(await row.locator("code").textContent()).toMatch(/^.{0,6}\*{16}$/u)
      expect(await page.getByLabel("Issued API key").count()).toBe(0)
      expect(
        await page.evaluate(() =>
          document.body.innerHTML.includes("preview-only-not-a-credential")
        )
      ).toBe(false)
      await page.reload()
      await page.locator('text="Production"').waitFor()
      expect(await row.count()).toBe(0)
      expect(unexpected).toStrictEqual([])
    } finally {
      await browser.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}, 60_000)
