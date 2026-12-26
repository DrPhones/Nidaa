import type { NextConfig } from "next";

// Security headers for every page and route. Static files under /_next/static and
// /fonts are served by Workers Static Assets without passing through Next.js, so
// public/_headers repeats the parts that matter there.
// script-src keeps 'unsafe-inline' because Next.js inlines its bootstrap and RSC
// payload scripts and the pages are prerendered (no per-request nonce). Only
// same-origin scripts load: that includes the Cloudflare challenge script under
// /cdn-cgi, and it blocks third-party scripts such as the Web Analytics beacon.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "media-src 'self' data: blob:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-src 'self' https://challenges.cloudflare.com",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    // Development needs eval for Fast Refresh, so the policy applies to production builds only.
    if (process.env.NODE_ENV !== "production") return [];
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Off for Cloudflare Workers: @opennextjs/cloudflare does not yet run Cache
  // Components renders correctly on workerd (requests hang; fix pending in
  // opennextjs/opennextjs-cloudflare#1318). Turn it and partialPrefetching back
  // on once a released adapter version supports it.
  cacheComponents: false,
  experimental: {
    serverActions: {
      // Up to 12 menu photos shrunk in the browser, each with a small display
      // copy (150 KB at most); 10 MB leaves room while the import action
      // enforces its own 7.5 MB total for the photos it reads.
      bodySizeLimit: "10mb",
    },
  },
  partialPrefetching: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
