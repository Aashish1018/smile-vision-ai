import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
import { config as hosting } from "./vercel";

const headers = Object.fromEntries(hosting.headers![0].headers.map((h) => [h.key, h.value]));
/** Only a page that shuts everybody else out may use several cores at once, which finding teeth in a photo needs. */
const alone = Object.fromEntries(Object.entries(headers).filter(([name]) => name.startsWith("Cross-Origin-")));

export default defineConfig(({ mode }) => {
  // Link previews only work with the picture's full address. Vercel says what that is by itself.
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const { VITE_SITE_URL, VITE_API_URL, API_ORIGIN } = loadEnv(mode, __dirname, ["VITE_", "API_"]);
  const site = (VITE_SITE_URL || (vercel ? `https://${vercel}` : "")).replace(/\/$/, "");
  return {
    server: {
      host: true,
      port: 5173,
      headers: alone,
      // The page asks for the API at its own address, so it works from a phone too.
      proxy: {
        "/api": {
          target: API_ORIGIN || "http://localhost:8000",
          configure: (proxy) => proxy.on("error", (_error, _request, answer) => "writeHead" in answer && answer.writeHead(502).end()),
        },
      },
    },
    // The online version gets the headers that Vercel gives it. They'd keep a build that has a server away from it.
    preview: { port: 5173, headers: VITE_API_URL ? alone : headers },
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
