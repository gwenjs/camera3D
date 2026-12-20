import { defineConfig } from 'vitest/config'
import { engineEntryAliases } from '@gwenjs/vite'

export default defineConfig({
  resolve: { alias: engineEntryAliases() },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // renderer-core and camera-core keep #gwen ids in their built files, so Vite loads them.
    // plugin-conformance imports dist/index.js; inlined, that import also goes through Vite,
    // so the built entry and the tests share one camera-core instead of two.
    server: {
      deps: { inline: ['@gwenjs/renderer-core', '@gwenjs/camera-core', '@gwenjs/plugin-conformance'] },
    },
    typecheck: {
      tsconfig: './tsconfig.test.json',
    },
  },
})
