import type { AuthSettings } from "@better-auth-ui/effect-ui"
import { Option } from "effect"
import {
  makeManageAccounts,
  readMultiSessionLabels
} from "./multi-session/manage-accounts"
import {
  makeMultiSessionUserButton,
  makeSwitchAccountSubmenu
} from "./multi-session/switch-account-submenu"

export {
  multiSessionPlugin,
  type MultiSessionPluginOptions,
  type MultiSessionLocalization
} from "@better-auth-ui/core/plugins/multi-session"
export { multiSessionLayer } from "./multi-session/client"
export {
  ManageAccounts,
  type ManageAccountsProps
} from "./multi-session/manage-accounts"
export {
  SwitchAccountSubmenu,
  type SwitchAccountSubmenuProps
} from "./multi-session/switch-account-submenu"

export function readMultiSessionOptions(
  settings: Pick<AuthSettings["Service"], "plugins">
) {
  return readMultiSessionLabels(settings).pipe(
    Option.map((localization) => ({
      localization,
      ManageAccounts: makeManageAccounts(localization),
      SwitchAccountSubmenu: makeSwitchAccountSubmenu(localization),
      UserButton: makeMultiSessionUserButton(localization)
    }))
  )
}

export type MultiSessionBinding = Option.Option.Value<
  ReturnType<typeof readMultiSessionOptions>
>
