import { defineConfig } from "vite"

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: "src/index.ts",
        "en-US": "src/en-US.ts",
        "de-DE": "src/de-DE.ts",
        "es-ES": "src/es-ES.ts",
        "pt-BR": "src/pt-BR.ts",
        "fr-FR": "src/fr-FR.ts"
      },
      formats: ["es"],
      fileName: "[name]"
    },
    rolldownOptions: {
      external: /^[^./](?!:[/\\])/u
    }
  }
})
