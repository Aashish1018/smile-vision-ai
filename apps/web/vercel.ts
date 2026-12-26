import type { VercelConfig } from "@vercel/config/v1";

/**
 * How Vercel serves the site. With API_ORIGIN set there (docs/deploy.md), `/api` is passed on to the server, at the page's own
 * address, so nothing has to be allowed across sites. Without it the site works without a server (src/example).
 */
const api = process.env.API_ORIGIN?.trim().replace(/\/$/, "");

/** Where a page may send something: OpenRouter hands it a key (src/lib/openrouter.ts), and Ollama may run next to the browser. */
const ELSEWHERE = "https://openrouter.ai http://localhost:11434 http://127.0.0.1:11434";

const headers: VercelConfig["headers"] = [
  {
    source: "/(.*)",
    headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
      {
        key: "Content-Security-Policy",
        value: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob: data:; connect-src 'self'${api ? ` ${ELSEWHERE}` : ""}; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'`,
      },
    ],
  },
  { source: "/assets/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
];

export const config: VercelConfig = {
  framework: "vite",
  buildCommand: api ? "VITE_API_URL=/ pnpm build" : "pnpm build",
  rewrites: [
    ...(api ? [{ source: "/api/:path*", destination: `${api}/api/:path*` }] : []),
    { source: "/((?!assets/|api/).*)", destination: "/index.html" },
  ],
  headers,
};
