import { defaultAuthLocale } from "@better-auth-ui/core"
import {
  siwePlugin,
  type SiweWalletManager
} from "@better-auth-ui/core/plugins/siwe"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it, vi } from "vitest"
import { siweAction } from "./components/auth/siwe-plugin"

const connector = {
  id: "local",
  label: "Fixture",
  connect: () => Promise.resolve({ address: "0xabc", chainId: 1 }),
  signMessage: () => Promise.resolve("fixture")
}
const config = { connector, domain: "localhost", uri: "http://localhost" }
const button = (name: string) => HtmlLocator.role("button", { name })

const startSignIn = (email: "none" | "optional" | "required") =>
  Effect.gen(function* () {
    const plugin = siwePlugin({ ...config, email })
    const sign = vi
      .fn<() => Promise<"SignedIn">>()
      .mockResolvedValue("SignedIn")
    const action = siweAction(
      { plugins: [plugin], localization: defaultAuthLocale.localization },
      sign
    )
    if (!action) throw new Error("Missing SIWE action")
    expect(action.WalletAccounts).toBeUndefined()
    const play = yield* HtmlPlay.make(action.Button, { disabled: false })
    yield* play.click(button(plugin.localization.continueWithEthereum))
    return { sign, play, plugin }
  })

it("signs immediately without email collection", () =>
  Effect.gen(function* () {
    const { sign, play } = yield* startSignIn("none")
    expect(sign).toHaveBeenCalledTimes(1)
    expect(play.root.emitted).toStrictEqual([{ _tag: "SignedIn" }])
  }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise))

it.each(["optional", "required"] as const)(
  "collects email in %s mode",
  (email) =>
    Effect.gen(function* () {
      const { sign, play, plugin } = yield* startSignIn(email)
      expect(sign).not.toHaveBeenCalled()
      yield* play.click(button(defaultAuthLocale.localization.settings.cancel))
      expect(play.root.emitted).toStrictEqual([])
      yield* play.click(button(plugin.localization.continueWithEthereum))
      yield* play.click(button(plugin.localization.signMessage))
      const required = email === "required"
      expect(sign).toHaveBeenCalledTimes(required ? 0 : 1)
      expect(play.root.emitted).toStrictEqual(
        required ? [] : [{ _tag: "SignedIn" }]
      )
      if (!required) return
      yield* play.type(Locator.attr("name", "siwe-email"), "invalid")
      yield* play.click(button(plugin.localization.signMessage))
      expect(sign).not.toHaveBeenCalled()
      yield* play.type(
        Locator.attr("name", "siwe-email"),
        "fixture@localhost.test"
      )
      yield* play.click(button(plugin.localization.signMessage))
      expect(sign).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ email: "fixture@localhost.test" })
      )
      expect(play.root.emitted).toStrictEqual([{ _tag: "SignedIn" }])
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
)

it("refreshes after manager changes, but not after cancelling removal", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const manager = {
          list: vi.fn<SiweWalletManager["list"]>().mockResolvedValue([
            {
              id: "wallet",
              address: "0xabc",
              chainId: 1,
              isPrimary: false,
              createdAt: new Date(0)
            }
          ]),
          createLinkChallenge: () =>
            Promise.resolve({ message: "local challenge" }),
          link: vi.fn<SiweWalletManager["link"]>().mockResolvedValue(undefined),
          setPrimary: vi
            .fn<SiweWalletManager["setPrimary"]>()
            .mockResolvedValue(undefined),
          unlink: vi
            .fn<SiweWalletManager["unlink"]>()
            .mockResolvedValue(undefined)
        }
        const plugin = siwePlugin({ ...config, walletManager: manager })
        const action = siweAction(
          { plugins: [plugin], localization: defaultAuthLocale.localization },
          () => Promise.resolve("Unavailable")
        )
        if (!action?.WalletAccounts) throw new Error("Missing wallet card")
        const play = yield* HtmlPlay.make(action.WalletAccounts, {})
        const labels = plugin.localization
        yield* play.click(button(labels.connectWallet))
        expect(manager.link).toHaveBeenCalledWith({
          address: "0xabc",
          chainId: 1,
          message: "local challenge",
          signature: "fixture"
        })
        yield* play.click(button(labels.setPrimary))
        expect(manager.setPrimary).toHaveBeenCalledWith("wallet")
        yield* play.click(button(labels.removeWallet))
        yield* play.click(
          button(defaultAuthLocale.localization.settings.cancel)
        )
        expect(manager.unlink).not.toHaveBeenCalled()
        yield* play.click(button(labels.removeWallet))
        yield* play.click(
          Locator.inside(
            HtmlLocator.role("alertdialog", { name: labels.removeWalletTitle }),
            button(labels.removeWallet)
          )
        )
        expect(manager.unlink).toHaveBeenCalledWith("wallet")
        expect(manager.list).toHaveBeenCalledTimes(4)
      })
    ).pipe(Effect.provide(TestHost.layer()))
  ))

it("leaves unregistered settings alone", () => {
  expect(
    siweAction(
      { plugins: [], localization: defaultAuthLocale.localization },
      () => Promise.resolve("Unavailable")
    )
  ).toBeUndefined()
})

it.each(["Cancelled", "Unavailable"] as const)(
  "does not emit a sign-in on %s",
  (outcome) =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const plugin = siwePlugin({ ...config, email: "none" })
          const action = siweAction(
            { plugins: [plugin], localization: defaultAuthLocale.localization },
            () => Promise.resolve(outcome)
          )
          if (!action) throw new Error("Missing SIWE action")
          const play = yield* HtmlPlay.make(action.Button, { disabled: false })
          yield* play.click(button(plugin.localization.continueWithEthereum))
          expect(play.root.emitted).toStrictEqual([])
          if (outcome === "Unavailable")
            yield* play.expect(HtmlLocator.role("alert")).toExist()
          else yield* play.expect(HtmlLocator.role("alert")).toBeAbsent()
        })
      ).pipe(Effect.provide(TestHost.layer()))
    )
)
