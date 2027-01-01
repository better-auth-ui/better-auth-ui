import { Array, Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { expect, it } from "vitest"
import { makePreviewWalletAccounts } from "./stories/siwe/preview-wallet-accounts"

const button = (name: string) => HtmlLocator.role("button", { name })
const dialog = HtmlLocator.role("alertdialog", {
  name: "Remove Ethereum wallet?"
})
const shortWallet = "0x71C765…d8976F"
const initialWallet = "0x71C7656EC7ab88b098defB751B7401B5f6d8976F"

it("removes only after confirmation and reconnects locally from the empty state", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(makePreviewWalletAccounts(), {})
        yield* play
          .expect(Locator.attr("title", initialWallet))
          .toHaveText(shortWallet)
        yield* play.expect(Locator.text("Primary")).toExist()
        yield* play.click(button("Remove wallet"))
        yield* play
          .expect(
            Locator.inside(dialog, Locator.text(initialWallet, { exact: true }))
          )
          .toExist()
        yield* play
          .expect(Locator.inside(dialog, button("Cancel")))
          .toHaveAttribute("autofocus", "")
        yield* play.click(button("Cancel"))
        expect(play.root.all(dialog)).toHaveLength(0)
        yield* play
          .expect(Locator.attr("title", initialWallet))
          .toHaveText(shortWallet)
        yield* play.click(button("Remove wallet"))
        yield* play.click(Locator.inside(dialog, button("Remove wallet")))
        yield* play
          .expect(Locator.text("No Ethereum wallets are connected."))
          .toExist()
        yield* play.click(button("Connect wallet"))
        yield* play.expect(Locator.text("Primary")).toExist()
        yield* play
          .expect(Locator.text("No Ethereum wallets are connected."))
          .toBeAbsent()
      })
    ).pipe(Effect.provide(TestHost.layer()))
  ))

it("links a second wallet and switches the primary wallet in an isolated preview", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(makePreviewWalletAccounts(), {})
        yield* play.expect(button("Set as primary")).toBeAbsent()
        yield* play.click(button("Connect wallet"))
        const rows = () =>
          Array.map(play.root.all(Locator.tag("div")), (row) =>
            Locator.textOf(row)
          )
        expect(rows()).toContainEqual(
          expect.stringContaining(`${shortWallet}PrimaryChain 1`)
        )
        yield* play.click(button("Set as primary"))
        expect(rows()).toContainEqual(
          expect.stringContaining(`${shortWallet}Chain 1Set as primary`)
        )
        yield* play.expect(Locator.text("Primary", { exact: true })).toExist()
      })
    ).pipe(Effect.provide(TestHost.layer()))
  ))
