import type { StorybookConfig } from "@storybook/html-vite"
import tailwindcss from "@tailwindcss/vite"

const storybook: StorybookConfig = {
  framework: "@storybook/html-vite",
  stories: ["../src/*.stories.ts"],
  staticDirs: [{ from: "../../../apps/docs/public/avatars", to: "/avatars" }],
  core: { disableTelemetry: true },
  viteFinal(config) {
    return {
      ...config,
      envDir: false,
      base: process.env.STORYBOOK_BASE_PATH ?? "/",
      plugins: [...(config.plugins ?? []), tailwindcss()],
      resolve: {
        ...config.resolve,
        conditions: ["module", "browser", "production"]
      }
    }
  }
}

export default storybook
