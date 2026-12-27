import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    license: { fileName: 'third-party-licenses.md' },
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Keep the shared React runtime out of the deferred editor group.
            { name: 'react', test: /[\\/]node_modules[\\/]react(-dom)?[\\/]/, priority: 10 },
            { name: 'modes', test: /[\\/]@codemirror[\\/]legacy-modes[\\/]/, priority: 5 },
            { name: 'parser', test: /[\\/]@lezer[\\/]/ },
            { name: 'editor', test: /[\\/](@codemirror|@uiw)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    strictPort: true,
    headers: { 'Content-Security-Policy': 'frame-src http://localhost:5173/__synvora_preview/ http://127.0.0.1:5173/__synvora_preview/' },
    proxy: {
      '/__synvora_preview/': 'http://127.0.0.1:5000',
      '/api': { target: 'http://127.0.0.1:5000', changeOrigin: false },
      '/socket.io': { target: 'http://127.0.0.1:5000', changeOrigin: false, ws: true },
    },
  },
})
