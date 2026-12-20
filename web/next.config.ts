import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Off for Cloudflare Workers: @opennextjs/cloudflare does not yet run Cache
  // Components renders correctly on workerd (requests hang; fix pending in
  // opennextjs/opennextjs-cloudflare#1318). Turn it and partialPrefetching back
  // on once a released adapter version supports it.
  cacheComponents: false,
  experimental: {
    serverActions: {
      // Up to 4 menu photos, each shrunk in the browser to about 0.5 MB; 8 MB
      // leaves room while the import action enforces its own 7.5 MB total.
      bodySizeLimit: "8mb",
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
