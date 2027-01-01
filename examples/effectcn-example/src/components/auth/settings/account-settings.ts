import { AccountSettingsDef } from "./definition"
import { init } from "./init"
import { update } from "./update"
import {
  makeAccountView,
  type AccountPluginCards,
  type AccountEmailCard,
  view
} from "./view"

export { AccountSettingsEvent, type AccountSettingsProps } from "./definition"

/** An email plugin replaces, rather than appends to, the existing email slot. */
export function makeAccountSettings<R = never, E = never>(
  pluginCards?: AccountPluginCards<R>,
  emailCard?: AccountEmailCard<E>
) {
  const render = makeAccountView(pluginCards, emailCard)
  return AccountSettingsDef.make({
    init,
    update,
    view: AccountSettingsDef.view((h, model) => render(h, model, h.props))
  })
}

export const AccountSettings = AccountSettingsDef.make({ init, update, view })
