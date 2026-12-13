import { fileURLToPath } from "node:url"
import { chromium } from "playwright"
import { build } from "vite"
import { expect, test } from "vitest"

const entry = fileURLToPath(
  new URL("components/auth/oauth-provider/consent/views.ts", import.meta.url)
)
const signedQuery =
  "?client_id=private-app&sig=private-signature&scope=email+custom&redirect_uri=https://consumer.test/destination&prompt=create"

const fixture = `
import { Effect } from 'effect'
import {BrowserHost} from 'effect/ui/html'
import * as MessageLog from 'effect/ui/MessageLog'
import { AuthSettings, SignUpWithEmailDetailed } from '@better-auth-ui/effect-ui'
import {makeOAuthConsent,makeOAuthSelectAccount,makeOAuthSignUp} from ${JSON.stringify(entry)}
const mode=location.hash.slice(1), calls=window.calls=[]
const log=MessageLog.makeMemory(); window.historyEntries=()=>JSON.stringify(log.entries())
const query=mode==='ordinary'?'':"?client_id=private-app&sig=private-signature&scope=email+custom&redirect_uri=https://consumer.test/destination&prompt=create"
const accounts=[{id:'first',name:'Private Person',email:'one@example.test'},{id:'other',name:'Second',email:'two@example.test'}]
let current=accounts[0], hold=false
window.switchAccount=()=>{current=accounts[1]}
window.delayRead=()=>{hold=true}
const options = {
  oauthQuery: query,
  host: {allowedRedirectOrigins:['https://consumer.test'],navigate:url=>calls.push(url)},
  provider: {
    session: async()=>{if(hold){hold=false;await new Promise(resolve=>{window.releaseRead=resolve})}return mode==='guest'?null:current},
    verify: async({client_id,oauth_query})=>{
      if(oauth_query!==query || client_id!=='private-app' || mode==='unverified') throw new Error('Unverified')
      return {client_name:'Private Client',policy_uri:'javascript:void(0)',tos_uri:'https://consumer.test/terms'}
    },
    accounts:async()=>accounts,
    activate: async id=>{calls.push(id); if(mode==='switch-failure')throw new Error('Session unavailable');if(mode!=='switch-unconfirmed')current=accounts.find(a=>a.id===id);if(mode==='switch-delayed')hold=true},
    consent: async input=>{
      calls.push(input)
      return {redirect:true,url:mode==='unsafe'?'https://wrong.test/':'https://consumer.test/done'}
    },
    continue: async input=>{
      calls.push(input)
      if(mode==='signup'&&calls.length===2) throw new Error('Unavailable')
      return {redirect:true,url:'https://consumer.test/done'}
    }
  }
}
window.replaceRequest=()=>{options.oauthQuery='?client_id=another'}
const C=['accounts','switch-failure','switch-unconfirmed','switch-delayed'].includes(mode)?makeOAuthSelectAccount(options):['signup','ordinary'].includes(mode)?makeOAuthSignUp(options):makeOAuthConsent(options)
const authClient={signUp:{email:async()=>{calls.push('registered');return {data:{token:'synthetic',user:{id:'u'}},error:null}}},getSession:async()=>({data:{session:{userId:'u'},user:{id:'u'}},error:null})}
const settings=AuthSettings.layer({authClient})
Effect.runFork(Effect.scoped(BrowserHost.mountEffect(C,{},document.querySelector('main')).pipe(Effect.andThen(Effect.never),Effect.provideService(MessageLog.MessageLog,log),Effect.provide(SignUpWithEmailDetailed.layerWithAdditionalFields),Effect.provide(settings))))
`

test("mounted authorization views verify requests, preserve decisions, and only follow trusted provider results", async () => {
  const bundle = await build({
    configFile: false,
    envDir: false,
    publicDir: false,
    logLevel: "silent",
    plugins: [
      {
        name: "fixture",
        enforce: "pre",
        load: (id) => (id === import.meta.filename ? fixture : null)
      }
    ],
    build: {
      write: false,
      lib: { entry: import.meta.filename, formats: ["es"] }
    }
  })
  if (!Array.isArray(bundle) || !bundle[0]?.output[0])
    throw new Error("Missing fixture")
  const script = bundle[0].output[0].code
  const browser = await chromium.launch({
    executablePath: process.env["CHROMIUM_PATH"] ?? "/usr/bin/chromium"
  })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(3500)
    await page.route("**/*", (route) =>
      route.fulfill({ contentType: "text/html", body: "<main></main>" })
    )
    const open = async (mode: string) => {
      await page.goto("about:blank")
      await page.goto(`http://fixture.test/#${mode}`)
      await page.addScriptTag({ type: "module", content: script })
    }
    const calls = () => page.evaluate<unknown[]>("window.calls")
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true })
    for (const mode of ["guest", "unverified"]) {
      await open(mode)
      await page
        .getByRole("heading", { name: "Invalid authorization request" })
        .waitFor()
      expect(await calls()).toStrictEqual([])
      expect(await button("Authorize").count()).toBe(0)
      expect(await page.getByText("custom", { exact: true }).count()).toBe(0)
    }
    for (const [action, accept] of [
      ["Cancel", false],
      ["Authorize", true]
    ] as const) {
      await open(accept ? "unsafe" : "consent")
      await page.getByText("View your email address", { exact: true }).waitFor()
      await page.getByText("custom", { exact: true }).waitFor()
      expect(
        await page.getByRole("link", { name: "Privacy policy" }).count()
      ).toBe(0)
      await button(action).click()
      await expect.poll(calls).toEqual([
        {
          accept,
          oauth_query: signedQuery
        },
        ...(accept ? [] : ["https://consumer.test/done"])
      ])
      expect(await button(action).isDisabled()).toBe(true)
      const log = await page.evaluate<string>("window.historyEntries()")
      expect(log).toContain("OAuth")
      expect(log).not.toMatch(
        /private-app|private-signature|Private Person|Private Client|consumer\.test/iu
      )
    }
    for (const [action, accept] of [
      ["Authorize", true],
      ["Cancel", false]
    ] as const) {
      await open("consent")
      await page.getByText("Signed in as Private Person").waitFor()
      await page.evaluate("window.switchAccount()")
      await button(action).click()
      expect(await calls()).toStrictEqual([])
      await page.getByText("Signed in as Second").waitFor()
      await button(action).click()
      await expect
        .poll(calls)
        .toEqual([
          { accept, oauth_query: signedQuery },
          "https://consumer.test/done"
        ])
    }
    for (const change of [
      "window.replaceRequest()",
      "history.replaceState(null,'','?changed')",
      "document.querySelector('main').replaceChildren()"
    ]) {
      await open("consent")
      await button("Authorize").waitFor()
      await page.evaluate("window.delayRead()")
      await button("Authorize").click()
      await page.waitForFunction("Boolean(window.releaseRead)")
      await page.evaluate(`${change}; window.releaseRead()`)
      expect(await calls()).toStrictEqual([])
    }
    await open("accounts")
    const first = page.getByRole("button", {
      name: /Continue: Private Person/u
    })
    await first.waitFor()
    await page.evaluate("window.switchAccount()")
    await first.click()
    await expect
      .poll(calls)
      .toEqual([
        "first",
        { selected: true, oauth_query: signedQuery },
        "https://consumer.test/done"
      ])
    await open("switch-delayed")
    await page.getByRole("button", { name: /Continue: Second/u }).click()
    await page.waitForFunction("Boolean(window.releaseRead)")
    await page.evaluate("window.replaceRequest();window.releaseRead()")
    expect(await calls()).toStrictEqual(["other"])
    await open("switch-unconfirmed")
    await page.getByRole("button", { name: /Continue: Second/u }).click()
    await page
      .getByRole("alert")
      .filter({ hasText: "This authorization request" })
      .waitFor()
    expect(await calls()).toStrictEqual(["other"])
    for (const current of [true, false]) {
      await open("accounts")
      await page
        .getByRole("button", {
          name: current ? /Continue: Private Person/u : /Continue: Second/u
        })
        .click()
      await expect.poll(calls).toEqual([
        ...(current ? [] : ["other"]),
        {
          selected: true,
          oauth_query: signedQuery
        },
        "https://consumer.test/done"
      ])
    }
    await open("switch-failure")
    const second = page.getByRole("button", { name: /Continue: Second/u })
    await second.click()
    await page
      .getByRole("alert")
      .getByText(
        "This authorization request is missing required information or is no longer valid."
      )
      .waitFor()
    expect(await calls()).toStrictEqual(["other"])
    expect(await second.isEnabled()).toBe(true)
    const submitRegistration = async (mode: "ordinary" | "signup") => {
      await open(mode)
      await page.locator("input[name=name]").fill("Example")
      await page.locator("input[name=email]").fill("example@example.test")
      await page.locator("input[name=password]").fill("synthetic-only")
      await page.locator("button[type=submit]").click()
    }
    await submitRegistration("ordinary")
    await expect.poll(calls).toEqual(["registered"])
    await submitRegistration("signup")
    await page.getByRole("heading", { name: "Account created" }).waitFor()
    await button("Try again").click()
    const created = {
      created: true,
      oauth_query: signedQuery
    }
    await expect
      .poll(calls)
      .toEqual(["registered", created, created, "https://consumer.test/done"])
    expect(await page.locator("form").count()).toBe(0)
  } finally {
    await browser.close()
  }
}, 30_000)
