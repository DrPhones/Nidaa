import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// The app has no time-based revalidation ('use cache', revalidate): pages
// prerendered at build time are served read-only from the static assets, so
// no R2 bucket or KV namespace is needed.
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
});
