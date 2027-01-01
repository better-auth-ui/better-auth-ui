import { createHash } from "node:crypto"
import { chromium, type Page } from "playwright"
import { expect, it } from "vitest"
import { fixture } from "../server/example"
import { startExampleSite } from "../server/run"
import { availablePort } from "./fixtures/account-settings-port"

// Canonical ordered geometry and paint from packages/react/src/components/settings/account/theme-preview.tsx.
const previews = [
  [
    "System",
    "System theme preview",
    35,
    "a887d37ea433dfefe3a782bf273e83c8dc41766730eebfa1f9317d8169a77703"
  ],
  [
    "Light",
    "Light",
    14,
    "75b7f3524c126a330a8290d916a92fa61765ca0a074aacb8e0c650f3473a70a3"
  ],
  [
    "Dark",
    "Dark",
    14,
    "4de7446dccf75c61a91dcf0bd3e5c65f1e900018f423594849cdef29b84156ae"
  ]
] as const

const icons = [
  ["rect 2 3 20 14 2", "line 8 21 16 21", "line 12 17 12 21"],
  [
    "circle 12 12 4",
    "path M12 2v2",
    "path M12 20v2",
    "path m4.93 4.93 1.41 1.41",
    "path m17.66 17.66 1.41 1.41",
    "path M2 12h2",
    "path M20 12h2",
    "path m6.34 17.66-1.41 1.41",
    "path m19.07 4.93-1.41 1.41"
  ],
  [
    "path M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"
  ]
]

async function withAccount(check: (page: Page) => Promise<void>) {
  const site = await startExampleSite({
    port: await availablePort(),
    dev: true,
    inspect: false,
    database: "fixture"
  })
  try {
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        viewport: { width: 1000, height: 900 },
        colorScheme: "light"
      })
      const response = await page.request.post(
        `${site.origin}/api/auth/sign-in/username`,
        {
          headers: { Origin: site.origin },
          data: { username: "fixture.account", password: fixture.password }
        }
      )
      expect(response.status()).toBe(200)
      expect(
        (await page.goto(`${site.origin}/settings/account`))?.status()
      ).toBe(200)
      await check(page)
    } finally {
      await browser.close()
    }
  } finally {
    await site.close()
  }
}

it("renders all three canonical shadcn previews and Lucide label icons", async () => {
  await withAccount(async (page) => {
    const group = page.getByRole("radiogroup", { name: "Theme", exact: true })
    await group.waitFor()
    expect(await group.getByRole("radio").count()).toBe(3)
    for (const [
      choiceIndex,
      [themeName, previewName, count, hash]
    ] of previews.entries()) {
      const choice = group.locator("label").nth(choiceIndex)
      expect(
        await choice
          .getByRole("radio", { name: themeName, exact: true })
          .count()
      ).toBe(1)
      const preview = choice.getByRole("img", {
        name: previewName,
        exact: true
      })
      expect(await preview.count(), `${themeName} canonical SVG`).toBe(1)
      expect(await preview.getAttribute("viewBox")).toBe("0 0 240 117")
      expect(await preview.getAttribute("fill")).toBe("none")
      const bounds = await preview.boundingBox()
      expect(bounds).not.toBeNull()
      expect((bounds?.width ?? 0) / (bounds?.height ?? 1)).toBeCloseTo(
        240 / 117,
        3
      )

      const geometry = await preview.evaluate((svg) => {
        const clips: Element[] = [...svg.querySelectorAll("clipPath")]
        return [...svg.querySelectorAll("*")].map((element) => {
          const node: (string | string[])[] = [element.localName]
          for (const attr of element.getAttributeNames().sort()) {
            if (attr === "id") continue
            const value = element.getAttribute(attr) ?? ""
            if (attr === "clip-path") {
              const target = document.querySelector(
                `#${CSS.escape(value.slice(5, -1))}`
              )
              node.push([attr, `url(#${target ? clips.indexOf(target) : -1})`])
            } else {
              node.push([attr, value])
            }
          }
          return node
        })
      })
      expect(geometry).toHaveLength(count)
      expect(
        createHash("sha256").update(JSON.stringify(geometry)).digest("hex")
      ).toBe(hash)

      const icon = choice.locator('svg[aria-hidden="true"]')
      expect(await icon.getAttribute("viewBox")).toBe("0 0 24 24")
      expect(await icon.getAttribute("stroke-width")).toBe("2")
      const shapes = await icon.locator("*").evaluateAll((elements) => {
        const attributes: globalThis.Record<string, readonly string[]> = {
          rect: ["x", "y", "width", "height", "rx"],
          line: ["x1", "y1", "x2", "y2"],
          circle: ["cx", "cy", "r"],
          path: ["d"]
        }
        return elements.map((element) =>
          [
            element.localName,
            ...(attributes[element.localName] ?? []).map((name) =>
              element.getAttribute(name)
            )
          ].join(" ")
        )
      })
      expect(shapes).toStrictEqual(icons[choiceIndex])
    }
  })
}, 30_000)

it("matches the Nova choice grid and checked radio in light and dark modes", async () => {
  await withAccount(async (page) => {
    const group = page.getByRole("radiogroup", { name: "Theme", exact: true })
    await group.waitFor()
    const radios = group.getByRole("radio")
    await expect.poll(() => radios.first().isChecked()).toBe(true)
    expect(
      await group.evaluate((element) => {
        const style = getComputedStyle(element)
        return [
          style.rowGap,
          style.columnGap,
          style.gridTemplateColumns.split(" ").length
        ]
      })
    ).toStrictEqual(["12px", "12px", 3])

    for (const [{ choice, mode }, index] of [
      [{ choice: "System", mode: "light" }, 0],
      [{ choice: "Dark", mode: "dark" }, 2]
    ] as const) {
      const radio = group.getByRole("radio", { name: choice, exact: true })
      if (mode === "dark") await radio.check()
      await expect
        .poll(() =>
          page.evaluate(() => document.documentElement.dataset["mode"])
        )
        .toBe(mode)
      expect(await radio.isChecked()).toBe(true)
      const selected = group.locator("label").nth(index)
      const unselected = group.locator("label").nth(1)
      expect(
        await unselected.evaluate(
          (element) => getComputedStyle(element).backgroundColor
        )
      ).toBe("rgba(0, 0, 0, 0)")
      expect(
        await selected.evaluate((label, dark) => {
          const actual = getComputedStyle(label)
          const probe = document.createElement("span")
          label.append(probe)
          probe.style.backgroundColor = `color-mix(in oklab,var(--primary) ${dark ? 10 : 5}%,transparent)`
          probe.style.borderColor = `color-mix(in oklab,var(--primary) ${dark ? 20 : 30}%,transparent)`
          const expected = getComputedStyle(probe)
          const styles = [
            actual.backgroundColor === expected.backgroundColor,
            actual.borderTopColor === expected.borderTopColor,
            actual.borderTopWidth
          ]
          probe.remove()
          return styles
        }, mode === "dark")
      ).toStrictEqual([true, true, "1px"])
      expect(
        await radio.evaluate((input) => {
          const actual = getComputedStyle(input)
          const mark = input.nextElementSibling
          const probe = document.createElement("span")
          input.parentElement?.append(probe)
          probe.style.color = "var(--primary)"
          probe.style.backgroundColor = "var(--primary-foreground)"
          const expected = getComputedStyle(probe)
          const markStyle = mark && getComputedStyle(mark)
          const styles = [
            actual.width,
            actual.height,
            actual.backgroundColor === expected.color,
            actual.borderTopColor === expected.color,
            markStyle?.width,
            markStyle?.height,
            markStyle?.backgroundColor === expected.backgroundColor
          ]
          probe.remove()
          return styles
        })
      ).toStrictEqual(["16px", "16px", true, true, "8px", "8px", true])
    }
    await page.reload()
    await expect
      .poll(() =>
        group.getByRole("radio", { name: "Dark", exact: true }).isChecked()
      )
      .toBe(true)
    await page.setViewportSize({ width: 510, height: 900 })
    expect(
      await group.evaluate(
        (element) =>
          getComputedStyle(element).gridTemplateColumns.split(" ").length
      )
    ).toBe(2)
  })
}, 30_000)
