import { defineConfig } from 'vite'
import { dirname, resolve } from 'node:path'
import dts from 'vite-plugin-dts'
import { engineEntryAliases } from "@gwenjs/vite";
import { gwenLibrary } from "@gwenjs/vite";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url))

// The #gwen/<x> engine entries resolve to their core module in the built file and in the
// declarations. vite-plugin-dts would turn the alias target into a relative path
// ("../@gwenjs/core"), so it skips these aliases and the declarations get the specifier.
const engineEntries = engineEntryAliases()

function toCoreSpecifiers(content: string): string {
  return content.replace(/(["'])(#gwen\/[a-z]+)\1/g, (text, quote: string, id: string) => {
    const entry = engineEntries.find(({ find }) => find.test(id))
    return entry ? `${quote}${entry.replacement}${quote}` : text
  })
}

export default defineConfig({
  plugins: [
    gwenLibrary(),
    dts({
      include: ["src"],
      outDir: "dist",
      rollupTypes: false,
      entryRoot: "src",
      pathsToAliases: false,
      aliasesExclude: engineEntries.map(({ find }) => find),
      beforeWriteFile: (filePath, content) => ({ filePath, content: toCoreSpecifiers(content) }),
    }),
  ],
  resolve: { alias: engineEntryAliases() },
  build: {
    lib: {
      entry: {
        index: resolve(__dirname, "src/index.ts"),
        module: resolve(__dirname, "src/module.ts"),
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external: [
        "@gwenjs/core",
        "@gwenjs/kit",
        /^@gwenjs\/.*/
      ],
    },
  },
});
