import type { Meta, StoryObj } from "@storybook/html-vite"
import { render, type Args } from "./sign-up-story-render"

const meta = {
  id: "effect-ui-kit-sign-up",
  title: "Effect UI Kit/Components/Authentication",
  render,
  args: { state: "ready" },
  argTypes: { state: { control: false } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<Args>

export default meta
export const Ready: StoryObj<Args> = { name: "Sign up" }
