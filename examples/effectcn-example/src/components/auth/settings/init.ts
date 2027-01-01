import { Option } from "effect"
import { readAccount } from "./read-account"
import {
  Account,
  AccountFormDef,
  Email,
  Notice,
  Pending
} from "./shared-definition"

export const init = AccountFormDef.init(($) =>
  $.set({
    maybeMenu: Option.none(),
    avatarPickerRevision: 0,
    account: Account.Loading(),
    email: Email.Editing(),
    pending: Pending.Idle(),
    notice: Notice.Quiet(),
    revision: 0
  }).run(readAccount())
)
