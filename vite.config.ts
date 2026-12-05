import { env } from "node:process";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vite";

const pwaOutputDirectory =
  env["VERCEL"] === "1" || env["NITRO_PRESET"] === "vercel"
    ? ".vercel/output/static"
    : ".output/public";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  server: { watch: { ignored: ["**/.output/**", "**/.vercel/**"] } },
  plugins: [
    tanstackStart({ server: { entry: "server" } }),
    nitro(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      outDir: pwaOutputDirectory,
      manifest: false,
      includeAssets: ["favicon.png", "manifest.webmanifest", "pwa-192x192.png", "pwa-512x512.png"],
      workbox: {
        globPatterns: ["**/*.{js,css}"],
        navigateFallback: null,
      },
    }),
  ],
});
