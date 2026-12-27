import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/site";
import { PLAN_LEVELS } from "@/server/public-plans";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    "",
    "/training-plan",
    ...PLAN_LEVELS.map(({ slug }) => `/training-plan/${slug}`),
    "/about",
  ].map((path) => ({ url: `${SITE_URL}${path}` }));
}
