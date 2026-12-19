import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  experimental: {
    serverActions: {
      // Up to 4 menu photos, each shrunk in the browser to about 0.5 MB; 8 MB
      // leaves room while the import action enforces its own 7.5 MB total.
      bodySizeLimit: "8mb",
    },
  },
  partialPrefetching: true,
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
