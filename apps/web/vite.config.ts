import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";

export default defineConfig(({ mode }) => {
  // Link previews only work with the picture's full address.
  const site = (loadEnv(mode, __dirname).VITE_SITE_URL ?? "").replace(/\/$/, "");
  return {
    server: { host: true, port: 5173 },
    preview: { port: 5173 },
    plugins: [react(), { name: "site-url", transformIndexHtml: (html: string) => html.replaceAll("%SITE_URL%", site) }],
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
    build: {
      assetsInlineLimit: 0, // the security policy in nginx.conf.template blocks fonts written into the CSS
      chunkSizeWarningLimit: 1000, // three.js, which only loads after the words are on screen
      rollupOptions: {
        output: { manualChunks: { react: ["react", "react-dom", "react-dom/client", "react-router-dom"] } },
      },
    },
  };
});
