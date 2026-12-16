import { editing } from "./definition"

export const signInInit = () => ({
  phase: editing(),
  visible: false,
  remembered: false
})
