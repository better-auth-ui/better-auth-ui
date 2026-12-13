import type { Meta, StoryObj } from "@storybook/html-vite"
import { BrowserHost } from "effect/ui/html"
import {
  makePreviewPersonalKeys,
  type PreviewScenario
} from "./stories/api-key/preview"
import { renderPreviewCanvas } from "./stories/security/preview-canvas"
import "./styles.css"

type PreviewArgs = { scenario: PreviewScenario }

const meta = {
  id: "effect-ui-api-key",
  title: "Effect UI Kit/Plugins/Core plugins",
  args: { scenario: "manager" },
  argTypes: { scenario: { control: false, table: { disable: true } } },
  parameters: { layout: "fullscreen" }
} satisfies Meta<PreviewArgs>

export default meta

export const ApiKeysPreview: StoryObj<PreviewArgs> = {
  name: "API keys",
  render: ({ scenario }) => {
    const canvas = renderPreviewCanvas((host) =>
      BrowserHost.mountEffect(makePreviewPersonalKeys(scenario), {}, host)
    )
    canvas.classList.replace("p-6", "p-4")
    canvas.classList.add("sm:p-10", "font-['Inter_Variable',sans-serif]")
    return canvas
  },
  play: async ({ args, canvas }) => {
    if (args.scenario === "populated") return
    await canvas.findByText("No API keys", { exact: true })
    const create = canvas.getByRole("button", { name: "Create API key" })
    create.click()
  }
}
