import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * No-nonce CSP (per the Next.js CSP guide): nonces force dynamic rendering and
 * don't work with Partial Prerendering, so inline scripts stay allowed. What
 * this still buys: no framing (clickjacking on Delete/Share), no plugins, no
 * <base> or form hijacking, and every fetch/script/font/image from this origin
 * only. React needs 'unsafe-eval' in development only.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Only on Vercel (HTTPS); it would break `next start` over plain http locally.
  ...(process.env.VERCEL ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" }, // frame-ancestors for older browsers
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
];

/** Player-steered AI text and private stories: keep them out of search results. */
const noIndex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      { source: "/s/:id", headers: noIndex },
      { source: "/play/:id", headers: noIndex },
    ];
  },
};

export default nextConfig;
