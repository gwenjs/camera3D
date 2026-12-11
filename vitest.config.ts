import { defineConfig } from 'vitest/config'
import { engineEntryAliases } from '@gwenjs/vite'

export default defineConfig({
  resolve: { alias: engineEntryAliases() },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    server: { deps: { inline: ['@gwenjs/renderer-core'] } },
    typecheck: {
      tsconfig: './tsconfig.test.json',
    },
  },
})
