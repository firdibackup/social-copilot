import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Nobody may show the app inside their own page (clickjacking), guess another type for a file, or read where a visitor
// came from in full. The microphone is for the editor's own recordings.
const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; object-src 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  // The tests are checked by `npm run typecheck`: with them the build needs more than the server's 1.7 GB for its type check.
  typescript: { tsconfigPath: "tsconfig.build.json" },
  // Mimo's PDF reader: pdfjs loads its worker and canvas at run time, which the bundler can't place.
  serverExternalPackages: ["pdf-parse", "@napi-rs/canvas"],
  // The slide marks (mark-stamp.ts) set the handle and slide number in this font when a slide is edited in Buat or Mimo.
  outputFileTracingIncludes: {
    "/buat": ["./assets/fonts/Inter-Bold.ttf"],
    "/mimo": ["./assets/fonts/Inter-Bold.ttf"],
    // The guide articles' link pictures read their fonts and logo at run time when one wasn't built ahead.
    "/panduan/[collection]/[slug]/opengraph-image": ["./assets/og/*"],
  },
  experimental: {
    agentUpgrade: "security",
    // Three 5 MB Mimo attachments plus multipart overhead; the route validates each file itself.
    proxyClientMaxBodySize: "16mb",
    // Stored files are compressed below 2 MB, but one Brand grid upload carries several tiles and a raw logo is
    // re-encoded on the server, so the request itself may still be larger.
    serverActions: { bodySizeLimit: "9mb" },
  },
  async headers() {
    // Admin pages (the blog's draft preview among them) are disallowed in robots.txt; this keeps them out of the
    // index even when linked from somewhere (SPEC.md §1).
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    // Staging and previews (VERCEL_ENV preview or a custom environment) stay out of search on every path, also
    // when their Vercel login is opened for a share link or a bypass token.
    if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return [{ source: "/:path*", headers: [...noindex, ...security] }];
    return [{ source: "/:path*", headers: security }, { source: "/admin/:path*", headers: noindex }];
  },
  async redirects() {
    return [
      // Studio became part of Buat.
      { source: "/studio", destination: "/buat", permanent: true },
      // Mimo is the new name for the AI chat; Next preserves the query string.
      { source: "/sigap", destination: "/mimo", permanent: true },
      // Ide Konten became Boost FYP (CEO, 15 Dec 2026); both stay signed-in only and out of search.
      { source: "/ide", destination: "/boost", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        // CSS Modules use Next's own pipeline; the Tailwind loader emits global CSS.
        condition: { not: { path: "*.module.css" } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const withNextIntl = createNextIntlPlugin();

export default withNextIntl(nextConfig);
