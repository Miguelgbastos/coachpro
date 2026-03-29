import { defineConfig } from 'vite'
import path from 'path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

/** Injeta preload do CSS para reduzir latência do caminho crítico (PageSpeed) */
function cssPreloadPlugin() {
  return {
    name: 'css-preload',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const cssMatch = html.match(/<link rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/)
        if (cssMatch) {
          const href = cssMatch[1]
          const preload = `    <link rel="preload" as="style" href="${href}" crossorigin />`
          return html.replace(cssMatch[0], preload + '\n' + cssMatch[0])
        }
        return html
      },
    },
  }
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cssPreloadPlugin(),
  ],
  resolve: {
    alias: {
      // Alias @ to the src directory
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: '../lp-dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (id.includes("node_modules/react/") || id.includes("node_modules/react-dom/")) return "react";
          if (id.includes("node_modules/react-router")) return "router";
        },
      },
    },
  },

  // File types to support raw imports. Never add .css, .tsx, or .ts files to this.
  assetsInclude: ['**/*.svg', '**/*.csv'],
})
