import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cloudflare } from '@cloudflare/vite-plugin'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** Stamp public/sw.js with a hash of the built files, so each deploy ships a new service worker. */
function serviceWorkerVersion(): Plugin {
  return {
    name: 'duit-sw-version',
    apply: 'build',
    writeBundle(options, bundle) {
      const sw = path.join(options.dir ?? '', 'sw.js')
      if (!existsSync(sw)) return
      const version = createHash('sha256')
        .update(Object.keys(bundle).sort().join('|'))
        .digest('hex')
        .slice(0, 12)
      writeFileSync(sw, readFileSync(sw, 'utf8').replace('__SW_VERSION__', version))
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), serviceWorkerVersion()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src/client'),
      '@shared': path.resolve(import.meta.dirname, 'src/shared'),
      '@worker': path.resolve(import.meta.dirname, 'src/worker'),
    },
  },
})
