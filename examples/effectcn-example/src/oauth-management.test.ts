import { fileURLToPath } from "node:url"
import tailwindcss from "@tailwindcss/vite"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, test } from "vitest"

const entry = fileURLToPath(
  new URL("virtual-oauth-management.js", import.meta.url)
)
async function fixture() {
  const result = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      lib: { entry, name: "ManagementFixture", formats: ["iife"] }
    },
    plugins: [
      tailwindcss(),
      {
        name: "synthetic-management",
        resolveId: (id) => (id === entry ? id : null),
        load: (id) =>
          id !== entry
            ? null
            : `
 import css from './styles.css?inline'; document.head.appendChild(document.createElement('style')).textContent=css;
 import { makeAuthorizedApplications, makeOAuthClients } from './components/auth/oauth-provider/management/index.ts'
 import * as MessageLog from 'effect/ui/MessageLog';const log=MessageLog.makeMemory();window.safeHistory=()=>{const entries=JSON.stringify(log.entries());return entries.includes('LoadedClients')&&!entries.includes('synthetic-value')&&!entries.includes('synthetic-rotated')};
 import { BrowserHost } from 'effect/ui/html'; import { Effect } from 'effect'
 let consents=['first','second'].map(id=>({id,clientId:'local',scopes:['email']})), clients=[]; const calls=window.calls=[];
 const slow=document.body.dataset.mode==='slow';if(slow)consents.push({id:'untouched',clientId:'slow',scopes:[]});let failOnce=slow;
 const apps=makeAuthorizedApplications({async listConsents(){if (!window.release) await new Promise(r=>window.release=r); return consents}, async publicClient(id){if(id==='slow')await new Promise(r=>window.metadata=r);return {client_name:id==='slow'?'Slow client':'Calendar',client_uri:'javascript:void(0)'}}, async deleteConsent(id){calls.push(id);if(id==='second'&&failOnce){failOnce=false;throw Error('synthetic failure')} consents=consents.filter(c=>c.id!==id)}});
 const owner={type:'organization',organizationId:'local',organizationSlug:'test'};
 const manager={async list(){return clients.map(c=>({...c,client_secret:'synthetic-value'}))},async create(o,input){calls.push([o,input]); const c={...input,client_id:'sample'}; clients=[c];return {...c,client_secret:'synthetic-value'}},async update(o,id,input){calls.push('update');clients=[{...clients[0],...input}];return clients[0]},async rotateSecret(){calls.push('rotate');return {...clients[0],client_secret:'synthetic-rotated'}},async delete(){calls.push('delete');clients=[]},async setDisabled(o,id,disabled){calls.push(disabled);clients=[{...clients[0],disabled}];return clients[0]}};
 const view=makeOAuthClients({manager,owner,copy:async s=>{window.copied=s==='synthetic-value'}});
 Effect.runFork(Effect.scoped(Effect.gen(function*(){yield* BrowserHost.mountEffect(apps,{},document.querySelector('main'));yield* BrowserHost.mountEffect(view,{},document.querySelector('aside'));yield* Effect.never}).pipe(Effect.provideService(MessageLog.MessageLog,log))))`
      }
    ]
  })
  if (!Array.isArray(result) || !result[0]) throw new Error("Missing fixture")
  return result[0].output[0].code
}

test.each([
  [1280, "light"],
  [1280, "dark"],
  [390, "light"],
  [390, "dark"]
] as const)(
  "editor at %ipx in %s mode matches control geometry and supports keyboard selection without saving",
  async (width, mode) => {
    const script = await fixture()
    const executablePath = process.env["CHROMIUM_PATH"]
    const browser = await chromium.launch(
      executablePath ? { executablePath } : {}
    )
    try {
      const page = await browser.newPage({
        viewport: { width, height: width === 390 ? 568 : 900 }
      })
      page.setDefaultTimeout(3500)
      await page.route("**/*", (route) => route.abort())
      await page.setContent(
        `<!doctype html><html data-mode="${mode}"><body><main></main><aside></aside></body></html>`
      )
      await page.addScriptTag({ content: script })
      const trigger = page
        .getByRole("button", { name: "Create client" })
        .first()
      const heading = page.getByRole("heading", { name: "OAuth clients" })
      expect(
        await heading.evaluate((el) => {
          const header = el.parentElement,
            section = el.closest("section")
          if (!header || !section)
            throw new Error("Missing OAuth clients header")
          return [
            getComputedStyle(header).rowGap,
            getComputedStyle(section).rowGap
          ]
        })
      ).toStrictEqual(["4px", "12px"])
      const card = page.locator("aside [data-slot=card]")
      await page.getByText("No OAuth clients", { exact: true }).waitFor()
      expect
        .soft(
          await card.evaluate((el) => [
            getComputedStyle(el).paddingTop,
            getComputedStyle(el).paddingBottom
          ])
        )
        .toEqual(["0px", "0px"])
      await trigger.click()
      const dialog = page.getByRole("dialog", { name: "Create client" })
      const footer = dialog.locator("footer")
      expect
        .soft(
          await footer.getByRole("button").evaluateAll((elements) =>
            elements.map((el) => {
              const style = getComputedStyle(el)
              return [style.height, style.fontSize, style.borderRadius]
            })
          )
        )
        .toEqual([
          ["32px", "14px", "10px"],
          ["32px", "14px", "10px"]
        ])
      const fill = await footer
        .getByRole("button", { name: "Cancel" })
        .evaluate((el, theme) => {
          const probe = document.createElement("span")
          probe.style.backgroundColor =
            theme === "dark"
              ? "color-mix(in oklab,var(--input) 30%,transparent)"
              : "var(--background)"
          el.append(probe)
          const color = getComputedStyle(probe).backgroundColor
          probe.remove()
          return {
            actual: getComputedStyle(el).backgroundColor,
            expected: color
          }
        }, mode)
      expect.soft(fill.actual).toBe(fill.expected)
      expect(await dialog.getByRole("textbox").count()).toBe(5)
      const combo = dialog.getByRole("combobox", { name: "Application type" })
      const style = await dialog.getByLabel("Client name").evaluate((el) => {
        const s = getComputedStyle(el)
        return {
          height: s.height,
          radius: s.borderRadius,
          transparent: s.backgroundColor === "rgba(0, 0, 0, 0)"
        }
      })
      expect.soft(style).toEqual({
        height: "32px",
        radius: "10px",
        transparent: mode === "light"
      })
      expect
        .soft((await dialog.getByLabel("Redirect URLs").boundingBox())?.height)
        .toBe(64)
      expect
        .soft(
          await dialog
            .getByText("Enter one URL per line.")
            .evaluate((el) => getComputedStyle(el).fontSize)
        )
        .toBe("14px")
      expect.soft((await combo.boundingBox())?.height).toBe(32)
      await combo.focus()
      await page.keyboard.press("Enter")
      const popup = page.getByRole("listbox")
      await popup.waitFor()
      await page.keyboard.press("End")
      await page.keyboard.press("Enter")
      await popup.waitFor({ state: "hidden" })
      expect(await combo.innerText()).toContain("Native")
      await combo.click()
      await popup.getByRole("option", { name: "Web" }).click()
      expect(await combo.innerText()).toContain("Web")
      await combo.focus()
      await page.keyboard.press("ArrowDown")
      await popup.waitFor()
      await page.keyboard.press("Escape")
      await popup.waitFor({ state: "hidden" })
      expect(await combo.evaluate((el) => el === document.activeElement)).toBe(
        true
      )
      const overflow = await dialog.evaluate((el) => ({
        vertical: el.scrollHeight > el.clientHeight,
        horizontal: el.scrollWidth !== el.clientWidth
      }))
      expect(overflow).toStrictEqual({
        vertical: width === 390,
        horizontal: false
      })
      await dialog.getByRole("button", { name: "Cancel" }).click()
      await dialog.waitFor({ state: "detached" })
      expect(
        await trigger.evaluate((el) => el === document.activeElement)
      ).toBe(true)
      expect(await page.evaluate("window.calls")).toStrictEqual([])
    } finally {
      await browser.close()
    }
  },
  30_000
)

test("one unresolved client does not block other rows; retry removes only remaining consents", async () => {
  const script = await fixture()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3500)
    await page.route("**/*", (r) => r.abort())
    await page.setContent(
      '<body data-mode="slow"><main></main><aside></aside></body>'
    )
    await page.addScriptTag({ content: script })
    await page.locator("main [aria-busy=true]").waitFor()
    await page.evaluate("window.release()")
    await page.getByText("Calendar", { exact: true }).waitFor()
    expect(
      await page.getByRole("button", { name: "Remove authorization" }).count()
    ).toBe(2)
    await page
      .getByRole("button", { name: "Remove authorization" })
      .first()
      .click()
    const dialog = page.getByRole("alertdialog")
    const confirm = dialog.getByRole("button", { name: "Remove", exact: true })
    await confirm.click()
    await dialog.getByRole("alert").getByText("Try again").waitFor()
    await confirm.click()
    await dialog.waitFor({ state: "detached" })
    await expect
      .poll(() =>
        page.getByRole("button", { name: "Remove authorization" }).count()
      )
      .toBe(1)
    await page.evaluate("window.metadata()")
    await page.getByText("Slow client", { exact: true }).waitFor()
    expect(await page.evaluate("window.calls")).toStrictEqual([
      "first",
      "second",
      "second"
    ])
  } finally {
    await browser.close()
  }
}, 30_000)

test("saving cleared optional fields replaces previous values with a merge manager", async () => {
  const script = await fixture()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3500)
    await page.route("**/*", (route) => route.abort())
    await page.setContent("<main></main><aside></aside>")
    await page.addScriptTag({ content: script })
    await page.getByRole("button", { name: "Create client" }).first().click()
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Client name").fill("Local editor")
    await dialog.getByLabel("Redirect URLs").fill("https://example.invalid/cb")
    const optional = [
      ["Scopes", "email"],
      ["Application URL", "https://example.invalid/app"],
      ["Logo URL", "https://example.invalid/logo"]
    ] as const
    for (const [label, value] of optional)
      await dialog.getByLabel(label).fill(value)
    await dialog.getByRole("button", { name: "Create client" }).click()
    await dialog.getByRole("button", { name: "Continue" }).click()
    const edit = page.getByRole("button", { name: "Edit client" })
    await edit.click()
    for (const [label, value] of optional) {
      const field = dialog.getByLabel(label)
      expect(await field.inputValue()).toBe(value)
      await field.fill("")
    }
    await dialog.getByRole("button", { name: "Save changes" }).click()
    await dialog.waitFor({ state: "detached" })
    await edit.click()
    for (const [label] of optional)
      expect.soft(await dialog.getByLabel(label).inputValue()).toBe("")
    await dialog.getByRole("button", { name: "Cancel" }).click()
  } finally {
    await browser.close()
  }
}, 30_000)

test("installed management scopes edits to the selected owner and only removes confirmed records", async () => {
  const script = await fixture()
  const executablePath = process.env["CHROMIUM_PATH"]
  const browser = await chromium.launch(
    executablePath ? { executablePath } : {}
  )
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 }
    })
    let leaked = false
    page.on("console", (message) => {
      leaked ||= /synthetic-(value|rotated)/u.test(message.text())
    })
    page.setDefaultTimeout(3500)
    await page.route("**/*", (r) => r.abort())
    await page.setContent("<main></main><aside></aside>")
    await page.addScriptTag({ content: script })
    const calls = () => page.evaluate("window.calls")
    await page
      .getByRole("heading", { name: "Connected applications" })
      .waitFor()
    await page.locator("main [aria-busy=true]").waitFor()
    await page.evaluate("window.release()")
    await page.getByText("Calendar", { exact: true }).waitFor()
    expect(await page.locator("main a").count()).toBe(0)
    await page.getByText("Permissions (1)").click()
    await page.getByText("View your email address", { exact: true }).waitFor()
    const remove = page.getByRole("button", { name: "Remove authorization" })
    await remove.click()
    const confirmation = page.getByRole("alertdialog", {
      name: "Remove authorization?"
    })
    expect((await confirmation.boundingBox())?.width).toBe(320)
    expect(await page.evaluate("document.activeElement.textContent")).toBe(
      "Cancel"
    )
    await page.keyboard.press("Shift+Tab")
    expect(await page.evaluate("document.activeElement.textContent")).toBe(
      "Remove"
    )
    await page.keyboard.press("Tab")
    expect(await page.evaluate("document.activeElement.textContent")).toBe(
      "Cancel"
    )
    await page.keyboard.press("Escape")
    expect(await remove.evaluate((el) => el === document.activeElement)).toBe(
      true
    )
    await page.setViewportSize({ width: 1024, height: 768 })
    expect(await calls()).toStrictEqual([])
    await remove.click()
    expect((await confirmation.boundingBox())?.width).toBe(384)
    await page.getByRole("button", { name: "Remove", exact: true }).click()
    await expect.poll(calls).toEqual(["first", "second"])
    await page.getByText("No connected applications").waitFor()
    await page.getByRole("button", { name: "Create client" }).first().click()
    const dialog = page.getByRole("dialog")
    await dialog.getByLabel("Client name").fill("Local app")
    await dialog.getByRole("combobox", { name: "Application type" }).click()
    await page.getByRole("option", { name: "Native" }).click()
    await dialog.getByLabel("Redirect URLs").fill("bad")
    await dialog.getByRole("button", { name: "Create client" }).click()
    expect(await calls()).toHaveLength(2)
    await dialog
      .getByLabel("Redirect URLs")
      .fill("https://example.invalid/cb\nhttps://example.invalid/cb")
    await dialog.getByRole("button", { name: "Create client" }).click()
    await dialog.getByLabel("Client secret", { exact: true }).waitFor()
    await dialog.getByRole("button", { name: "Copy to clipboard" }).click()
    expect(await page.evaluate("window.copied")).toBe(true)
    expect(await page.evaluate("window.safeHistory()")).toBe(true)
    await dialog.getByRole("button", { name: "Continue" }).click()
    expect(await calls()).toStrictEqual([
      "first",
      "second",
      [
        {
          type: "organization",
          organizationId: "local",
          organizationSlug: "test"
        },
        {
          client_name: "Local app",
          application_type: "native",
          redirect_uris: ["https://example.invalid/cb"]
        }
      ]
    ])
    await page.getByRole("switch").click()
    await page.getByRole("button", { name: "Edit client" }).click()
    expect(
      await dialog
        .getByRole("combobox", { name: "Application type" })
        .innerText()
    ).toContain("Native")
    await dialog.getByLabel("Client name").fill("Changed")
    await dialog.getByRole("button", { name: "Save changes" }).click()
    await page.getByText("Changed", { exact: true }).waitFor()
    await page.getByRole("button", { name: "Rotate secret" }).click()
    const alert = page.getByRole("alertdialog")
    await alert.getByRole("button", { name: "Rotate secret" }).click()
    await dialog.getByLabel("Client secret", { exact: true }).waitFor()
    await page.keyboard.press("Escape")
    const del = page.getByRole("button", { name: "Delete client" })
    await del.click()
    await alert.getByRole("button", { name: "Cancel" }).click()
    await del.click()
    await alert.getByRole("button", { name: "Delete client" }).click()
    await page.getByText("No OAuth clients", { exact: true }).waitFor()
    expect(await page.evaluate("window.safeHistory()")).toBe(true)
    expect(leaked).toBe(false)
    expect(((await calls()) as unknown[]).slice(3)).toStrictEqual([
      true,
      "update",
      "rotate",
      "delete"
    ])
  } finally {
    await browser.close()
  }
}, 30_000)
