import type { Meta, StoryObj } from "@storybook/html-vite"
import { render, type Args } from "./sign-up-story-render"

const meta = {
  id: "effect-ui-kit-sign-up",
  title: "Effect UI Kit/Components/Component states/Sign up",
  render,
  args: { state: "ready" },
  argTypes: { state: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Pending: StoryObj<Args> = { args: { state: "pending" } }
export const Unconfirmed: StoryObj<Args> = { args: { state: "unconfirmed" } }
export const Accepted: StoryObj<Args> = { args: { state: "accepted" } }
