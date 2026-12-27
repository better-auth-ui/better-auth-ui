import { transformAsync } from "@babel/core"
import type { Plugin } from "vite"

/**
 * Compiles component sources with React Compiler, as an app that installs the
 * registry components can do.
 */
export function reactCompiler(): Plugin {
  return {
    name: "better-auth-ui:react-compiler",
    enforce: "pre",
    config: () => ({ optimizeDeps: { include: ["react/compiler-runtime"] } }),
    async transform(code, id) {
      const [filename = id] = id.split("?")
      if (!/\/src\/.*\.tsx?$/u.test(filename)) return null

      const result = await transformAsync(code, {
        babelrc: false,
        configFile: false,
        filename,
        parserOpts: { plugins: ["jsx", "typescript"] },
        plugins: ["babel-plugin-react-compiler"],
        sourceMaps: true
      })
      return result?.code
        ? { code: result.code, map: result.map ?? null }
        : null
    }
  }
}
