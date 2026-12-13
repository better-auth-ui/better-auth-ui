import { Option, Redacted } from "effect"
import { Button } from "#ui/button"
import {
  Account,
  AccountFormDef,
  Message,
  Notice,
  type Model
} from "./shared-definition"
import { busy } from "./shared-update"

export const maybeAccountSnapshot = ({ account }: Model) =>
  Account.is("Available")(account)
    ? Option.some(Redacted.value(account.snapshot))
    : Option.none()

export const accountPending = (model: Model) =>
  Account.is("Loading")(model.account) || busy(model)

export const feedback = AccountFormDef.fragment(
  (h, { account, notice }: Model) => {
    const alert = Notice.is("Failed")(notice) ? notice.text : ""
    const status = Notice.is("Success")(notice) ? notice.text : ""
    return [
      h.p
        .attr("role", "alert")
        .class(alert ? "text-sm text-destructive" : "sr-only")
        .children(alert),
      h.p
        .attr("role", "status")
        .class(status ? "text-sm text-muted-foreground" : "sr-only")
        .children(status),
      Account.is("Unavailable")(account) &&
        Button(h, {
          size: "sm",
          variant: "outline",
          props: { type: "button" },
          onPress: Message.RetriedRead()
        })
          .class("self-start")
          .children("Try Again"),
      Account.is("SignedOut")(account) &&
        h.p
          .class("text-sm text-muted-foreground")
          .children("Sign in to manage account settings.")
    ]
  }
)
