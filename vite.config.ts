import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const api = process.env.API_PORT ?? "8787";

export default defineConfig({
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        id: "/",
        name: "KalPulse",
        short_name: "KalPulse",
        description: "Private calorie and weight tracker.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0d0f0d",
        theme_color: "#0d0f0d",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // App shell only. API replies and photos are never stored by the service worker.
        importScripts: ["/push-sw.js"],
        globIgnores: ["push-sw.js"],
        globPatterns: ["**/*.{js,css,html,woff2,svg}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  server: { host: true, proxy: { "/api": `http://127.0.0.1:${api}` } },
  // Small fonts stay as files: the security policy only allows fonts from this site.
  build: { target: "safari17", chunkSizeWarningLimit: 700, assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
});
