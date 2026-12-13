import { baseAuthViewPaths } from "./organization-route-config.ts"

export const publicNavigationMeta = {
  name: "effect-ui-kit-example-public-navigation",
  content: "enabled"
} as const

export function addPublicNavigationMarker(html: string) {
  const { name, content } = publicNavigationMeta
  return html.replace(
    "</head>",
    `<meta name="${name}" content="${content}"></head>`
  )
}

export const publicSignInPath = `/auth/${baseAuthViewPaths.signIn}`
export const publicSignUpPath = `/auth/${baseAuthViewPaths.signUp}`

export function isPublicNavigationPath(path: string) {
  return path === "/" || path === publicSignInPath || path === publicSignUpPath
}
