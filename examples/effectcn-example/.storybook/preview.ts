import type { Preview } from "@storybook/html-vite"

const preview: Preview = {
  globalTypes: {
    mode: {
      description: "Color mode",
      toolbar: {
        title: "Mode",
        icon: "mirror",
        items: [
          { value: "inherit", title: "Inherit" },
          { value: "light", title: "Light", icon: "sun" },
          { value: "dark", title: "Dark", icon: "moon" }
        ],
        dynamicTitle: true
      }
    }
  },
  initialGlobals: { mode: "inherit" },
  parameters: {
    backgrounds: { disable: true },
    options: {
      storySort: {
        includeNames: true,
        order: [
          "Effect UI Kit",
          [
            "Components",
            [
              "Authentication",
              [
                "Auth",
                "Sign in",
                "Sign up",
                "Forgot password",
                "Reset password",
                "Sign out",
                "Verify email"
              ],
              "User",
              ["User avatar", "User button", "User view"],
              "Account settings",
              ["Settings", "Account settings", "User profile", "Change email"],
              "Component states",
              ["Reset link sent"],
              "Auth",
              ["Password Recovery OTP", ["Request Code", "Reset Password"]],
              "Verify Email OTP",
              ["Verify email with a code (fixture)"]
            ],
            "Plugins",
            [
              "*",
              "Integrations",
              ["OAuth clients", "Agent authorizations", "Wallet accounts"]
            ]
          ]
        ]
      }
    }
  },
  decorators: [
    (story, context) => {
      const mode: unknown = context.globals.mode
      const root = document.documentElement

      if (mode === "light" || mode === "dark") {
        root.dataset.mode = mode
      } else if (
        window.parent === window ||
        document.referrer.includes("/storybook/")
      ) {
        root.dataset.mode = window.matchMedia("(prefers-color-scheme: dark)")
          .matches
          ? "dark"
          : "light"
      }

      return story()
    }
  ]
}

export default preview
