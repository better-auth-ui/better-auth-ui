import type { Localization } from "@better-auth-ui/core"
import {
  linkSiweWalletOptions,
  type siwePlugin,
  type SiweWalletManager
} from "@better-auth-ui/core/plugins/siwe"
import { Array, Effect, Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Button } from "#ui/button"
import { card, cardContent } from "../../ui/card"
import {
  walletCancelRef,
  walletConfirmRef,
  walletDialog,
  walletIcon
} from "./wallet-dialog"

const removeTrigger = (id: string) => Html.ref(`siwe-remove:${id}`, "button")
const connectTrigger = Html.ref("siwe-connect", "button")

const Wallet = Schema.Struct({
  id: Schema.String,
  address: Schema.String,
  chainId: Schema.Number,
  isPrimary: Schema.Boolean
})
const Wallets = Schema.Array(Wallet)
const Operation = UiSchema.TaggedEnum({
  List: {},
  Link: {},
  Promote: { id: Schema.String },
  Remove: { id: Schema.String }
})
const Message = UiSchema.TaggedEnum({
  Requested: { operation: Operation },
  SelectedRemoval: { id: Schema.String },
  CancelledRemoval: {},
  Loaded: { wallets: Wallets, removed: Schema.Boolean },
  WrappedTab: { reverse: Schema.Boolean },
  RestoredFocus: {},
  Failed: {}
})

export function makeWalletAccounts(
  plugin: ReturnType<typeof siwePlugin>,
  locale: Localization,
  manager: SiweWalletManager
) {
  const labels = plugin.localization
  const Manage = Command.make(
    "ManageSiweWallet",
    { args: { operation: Operation } },
    ({ operation }) =>
      Effect.tryPromise(async (signal) => {
        signal.throwIfAborted()
        if (Operation.is("Link")(operation)) {
          await linkSiweWalletOptions(
            {
              ...manager,
              createLinkChallenge: (wallet) => {
                signal.throwIfAborted()
                return manager.createLinkChallenge(wallet)
              },
              link: (proof) => {
                signal.throwIfAborted()
                return manager.link(proof)
              }
            },
            {
              ...plugin.connector,
              connect: () => plugin.connector.connect(),
              signMessage: (input) => {
                signal.throwIfAborted()
                return plugin.connector.signMessage(input)
              }
            }
          ).mutationFn()
        } else if (Operation.is("Promote")(operation)) {
          await manager.setPrimary(operation.id)
        } else if (Operation.is("Remove")(operation)) {
          await manager.unlink(operation.id)
        }
        signal.throwIfAborted()
        const rows = await manager.list(signal)
        signal.throwIfAborted()
        return Message.Loaded({
          removed: Operation.is("Remove")(operation),
          wallets: Array.map(rows, ({ id, chainId, address, isPrimary }) => ({
            id,
            chainId,
            address,
            isPrimary
          }))
        })
      }).pipe(Effect.orElseSucceed(() => Message.Failed()))
  )
  const pending = Schema.Literals(["busy", "ready", "failed"])
  return Html.component({
    name: "WalletAccounts",
    props: Schema.Struct({}),
    model: Schema.Struct({
      phase: pending,
      wallets: Wallets,
      maybeRemoval: Schema.Option(Schema.String)
    }),
    message: Message,
    restore: false
  }).make({
    init: ($) =>
      $.set({ phase: "busy", wallets: [], maybeRemoval: Option.none() }).run(
        Manage.make({ operation: Operation.List() })
      ),
    update: {
      SelectedRemoval: ($, { id }) =>
        $.model.phase === "busy"
          ? $
          : $.evolve({ maybeRemoval: Option.some(id) }),

      CancelledRemoval: ($) =>
        Option.match($.model.maybeRemoval, {
          onNone: () => $,
          onSome: (id) =>
            $.evolve({ maybeRemoval: Option.none() }).run(
              HtmlCommand.focus(removeTrigger(id), () =>
                Message.RestoredFocus()
              )
            )
        }),

      WrappedTab: ($, { reverse }) =>
        Option.isSome($.model.maybeRemoval)
          ? $.run(
              HtmlCommand.focus(
                reverse ? walletConfirmRef : walletCancelRef,
                () => Message.RestoredFocus()
              )
            )
          : $,

      RestoredFocus: ($) => $,

      Requested: ($, { operation }) => {
        if ($.model.phase === "busy") return $
        if (
          Operation.is("Remove")(operation) &&
          !Option.contains($.model.maybeRemoval, operation.id)
        )
          return $
        return $.evolve({ phase: "busy", maybeRemoval: Option.none() }).run(
          Manage.make({ operation })
        )
      },

      Loaded: ($, { wallets, removed }) => {
        const next = $.evolve({ phase: "ready", wallets })
        return removed
          ? next.run(
              HtmlCommand.focus(connectTrigger, () => Message.RestoredFocus())
            )
          : next
      },

      Failed: ($) => $.evolve({ phase: "failed" })
    },
    view: (h, model) => {
      const busy = model.phase === "busy"
      const smallAction =
        "rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem]"
      return h.section
        .class(
          "flex min-w-0 flex-col gap-3 [&_button:focus-visible]:outline-none [&_button:focus-visible]:border-ring [&_button:focus-visible]:ring-3 [&_button:focus-visible]:ring-ring/50"
        )
        .attr("aria-busy", busy ? "true" : "false")
        .children(
          h.div.class("flex items-end justify-between gap-3").children(
            h.div
              .class("flex min-w-0 flex-col gap-1")
              .children(
                h.h2.class("text-sm font-semibold").children(labels.wallets),
                h.p
                  .class("text-xs text-muted-foreground")
                  .children(labels.walletsDescription)
              ),
            Button(h, {
              element: h.button.ref(connectTrigger),
              size: "sm",
              class: smallAction,
              props: { type: "button", disabled: busy },
              onPress: Message.Requested({ operation: Operation.Link() })
            }).children(labels.connectWallet)
          ),
          model.phase === "failed" &&
            h.p.attr("role", "alert").children(locale.errors.generic),
          card(h)
            .class("min-w-0 rounded-[14px] py-0!")
            .children(
              cardContent(h)
                .class("flex flex-col gap-2 px-0!")
                .children(
                  model.phase === "ready" &&
                    Array.isReadonlyArrayEmpty(model.wallets) &&
                    h.div
                      .class(
                        "flex items-center gap-3 p-4 text-muted-foreground"
                      )
                      .children(
                        walletIcon(h, "size-5"),
                        h.p.class("text-sm").children(labels.noWallets)
                      ),
                  ...Array.map(model.wallets, (wallet) => {
                    const shortAddress =
                      wallet.address.length > 14
                        ? `${wallet.address.slice(0, 8)}…${wallet.address.slice(-6)}`
                        : wallet.address
                    return h.div
                      .key(wallet.id)
                      .class(
                        "flex min-w-0 flex-wrap items-center gap-3 rounded-lg p-3"
                      )
                      .children(
                        h.div
                          .class(
                            "flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted"
                          )
                          .children(walletIcon(h, "size-4")),
                        h.div
                          .class("flex min-w-0 flex-1 flex-col gap-0.5")
                          .children(
                            h.div
                              .class("flex min-w-0 items-center gap-2")
                              .children(
                                h.span
                                  .class("sr-only")
                                  .children(wallet.address),
                                h.span
                                  .class(
                                    "truncate font-mono text-sm font-medium"
                                  )
                                  .attrs({
                                    title: wallet.address,
                                    "aria-hidden": "true"
                                  })
                                  .children(shortAddress),
                                wallet.isPrimary &&
                                  h.span
                                    .class(
                                      "inline-flex h-5 shrink-0 items-center rounded-full border border-transparent bg-secondary px-2 text-xs font-medium text-secondary-foreground"
                                    )
                                    .children(labels.primary)
                              ),
                            h.span
                              .class("text-xs text-muted-foreground")
                              .children(
                                labels.chain.replace(
                                  "{{chainId}}",
                                  String(wallet.chainId)
                                )
                              )
                          ),
                        !wallet.isPrimary &&
                          Button(h, {
                            size: "sm",
                            variant: "outline",
                            class: `${smallAction} shadow-none dark:bg-input/30`,
                            props: { type: "button", disabled: busy },
                            onPress: Message.Requested({
                              operation: Operation.Promote({ id: wallet.id })
                            })
                          }).children(labels.setPrimary),
                        Button(h, {
                          element: h.button.ref(removeTrigger(wallet.id)),
                          size: "icon-sm",
                          variant: "outline",
                          class:
                            "rounded-[min(var(--radius-md),12px)] shadow-none dark:bg-input/30 [&_svg]:size-4",
                          props: { type: "button", disabled: busy },
                          onPress: Message.SelectedRemoval({ id: wallet.id })
                        })
                          .attr("aria-label", labels.removeWallet)
                          .children(
                            h.svg
                              .attrs({
                                viewBox: "0 0 24 24",
                                fill: "none",
                                stroke: "currentColor",
                                "stroke-width": "2",
                                "stroke-linecap": "round",
                                "aria-hidden": "true"
                              })
                              .class("size-4")
                              .children(
                                h.path.attr("d", "M18 6 6 18 M6 6l12 12")
                              )
                          ),
                        Option.contains(model.maybeRemoval, wallet.id) &&
                          walletDialog(h, {
                            address: wallet.address,
                            labels,
                            cancelLabel: locale.settings.cancel,
                            cancel: Message.CancelledRemoval(),
                            wrappedTab: (reverse) =>
                              Message.WrappedTab({ reverse }),
                            confirm: Message.Requested({
                              operation: Operation.Remove({ id: wallet.id })
                            })
                          })
                      )
                  })
                )
            )
        )
    }
  })
}
