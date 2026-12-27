import { EffectCN, EffectUI } from "../components/icons/effect-ui.tsx"
import { HeroUI } from "../components/icons/heroui.tsx"
import { React as ReactIcon } from "../components/icons/react.tsx"
import { Shadcn } from "../components/icons/shadcn.tsx"
import { Solid } from "../components/icons/solid.tsx"
import { Zaidan } from "../components/icons/zaidan.tsx"

export const libraries = [
  {
    id: "shadcn",
    icon: Shadcn,
    frameworkIcon: ReactIcon,
    integrations: ["nextjs", "tanstack-start"],
    storybook: "/storybook/shadcn/",
    name: "shadcn/ui",
    framework: "React",
    imageWidth: 768,
    imageHeight: 1020,
    command: "bun x shadcn@latest add @better-auth-ui/auth",
    description: "Add components to your codebase with the shadcn CLI."
  },
  {
    id: "heroui",
    icon: HeroUI,
    frameworkIcon: ReactIcon,
    integrations: ["nextjs", "tanstack-start"],
    storybook: "/storybook/heroui/",
    name: "HeroUI",
    framework: "React",
    imageWidth: 768,
    imageHeight: 1000,
    command:
      "bun add @better-auth-ui/heroui@latest @better-auth-ui/react@latest @better-auth-ui/core@latest",
    description: "Install the HeroUI components and shared React hooks."
  },
  {
    id: "zaidan",
    icon: Zaidan,
    frameworkIcon: Solid,
    integrations: ["tanstack-start"],
    storybook: "/storybook/zaidan/",
    name: "Zaidan",
    framework: "SolidJS",
    imageWidth: 384,
    imageHeight: 458,
    command:
      "bun add @better-auth-ui/solid@latest @better-auth-ui/core@latest @tanstack/solid-query",
    description: "Install the Solid hooks, then add the Zaidan components."
  },
  {
    id: "effectcn",
    icon: EffectCN,
    frameworkIcon: EffectUI,
    integrations: [],
    storybook: "/storybook/effect-ui-kit/index.html",
    name: "EffectCN",
    framework: "Effect UI",
    imageWidth: 768,
    imageHeight: 928,
    command:
      "bun x shadcn@latest add https://better-auth-ui.com/r/effectcn/auth-view.json",
    description:
      "Install editable auth views and the Effect UI SDK with the shadcn CLI."
  }
] as const

export const signInPaths = {
  React: "components/auth/sign-in",
  SolidJS: "components/sign-in",
  "Effect UI": "components/auth/sign-in"
}

export const integrationNames = {
  nextjs: "Next.js",
  "tanstack-start": "TanStack Start"
} as const

export function libraryLinks(library: (typeof libraries)[number]) {
  const root = `/docs/${library.id}`
  return [
    ...library.integrations.map((id) => ({
      name: integrationNames[id],
      href: `${root}/integrations/${id}`
    })),
    {
      name: "Sign-in component",
      href: `${root}/${signInPaths[library.framework]}`
    }
  ]
}
