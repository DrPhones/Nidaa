import type { MetadataRoute } from "next";
import { appUrl } from "@/server/http";

// APP_URL is a runtime variable on Cloudflare, not known at build time.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Staff pages and the secret links of orders, screens and cards.
      disallow: ["/dashboard", "/onboarding", "/api/", "/t/", "/s/", "/c/"],
    },
    sitemap: `${appUrl()}/sitemap.xml`,
  };
}
