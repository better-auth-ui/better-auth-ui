import type { Meta, StoryObj } from "@storybook/html-vite"
import { render, type Args } from "./sign-out-story-render"

const meta = {
  id: "effect-ui-kit-sign-out",
  title: "Effect UI Kit/Components/Component states/Sign out",
  render,
  args: { outcome: "pending" },
  argTypes: { outcome: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Unconfirmed: StoryObj<Args> = { args: { outcome: "unconfirmed" } }
export const SignedOut: StoryObj<Args> = { args: { outcome: "signedOut" } }
