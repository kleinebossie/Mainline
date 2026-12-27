import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";

/** The app pages hold nothing without a visitor's own data. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/today",
        "/analysis",
        "/library",
        "/progress",
        "/settings",
        "/onboarding",
        "/train/",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
