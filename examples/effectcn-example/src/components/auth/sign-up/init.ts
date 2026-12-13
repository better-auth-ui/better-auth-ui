import { Option } from "effect"
import { Phase, type signUpDefinition } from "./definition"

export const registrationInit = <Name extends string, Msg, Event>(
  def: ReturnType<typeof signUpDefinition<Name, Msg, Event>>
) =>
  def.init(() => ({
    phase: Phase.Editing({
      visible: false,
      maybePasswordIssue: Option.none(),
      failed: false
    })
  }))
