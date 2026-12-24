import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const local = { host: '127.0.0.1', port: 5173, strictPort: true }

export default defineConfig({
  resolve: { alias: { 'word-renderer': existsSync(new URL('./node_modules/docx-preview/package.json', import.meta.url))
    ? 'docx-preview' : fileURLToPath(new URL('./src/basicWord.js', import.meta.url)) } },
  plugins: [react(), tailwindcss()],
  server: local,
  preview: local,
})
