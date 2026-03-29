import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const isBuild = mode === "production";
  return {
    base: '/app/',
    server: {
      port: 3000,
      host: "0.0.0.0",
    },
    plugins: [
      tailwindcss(),
      react(),
      // Em produção remove o CDN do Tailwind (usar só o CSS do build)
      isBuild && {
        name: "remove-tailwind-cdn",
        transformIndexHtml(html: string) {
          return html.replace(
            /<script src="https:\/\/cdn\.tailwindcss\.com"><\/script>\n?\s*/g,
            ""
          );
        },
      },
    ].filter(Boolean),
    // Variáveis de ambiente são automaticamente expostas via import.meta.env
    // quando começam com VITE_
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "."),
      },
    },
  };
});
