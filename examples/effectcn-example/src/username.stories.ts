import type { Meta, StoryObj } from "@storybook/html-vite"
import {
  renderSignIn,
  renderSignUp,
  renderUserProfile
} from "./stories/username/previews"
import "./styles.css"
import "./components/auth/sign-in.css"

const meta = {
  id: "effect-ui-username",
  title: "Effect UI Kit/Plugins/Core plugins",
  parameters: { layout: "fullscreen" }
} satisfies Meta

export default meta

export const SignIn: StoryObj = {
  name: "Username sign in",
  render: renderSignIn
}
export const SignUp: StoryObj = {
  name: "Username sign up",
  render: renderSignUp
}
export const UserProfile: StoryObj = {
  name: "Username profile",
  render: renderUserProfile
}
