import type { MetadataRoute } from "next";
import { BRAND, SITE_URL } from "@/lib/brand";

/**
 * Sitemap.
 *
 * Only the public marketing pages. The app routes are deliberately absent: they
 * are `robots: noindex`, and listing a noindex URL in a sitemap is a
 * contradictory signal that search engines resolve by trusting the least
 * specific of the two.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = [
    { path: "", priority: 1 },
    { path: "/pricing", priority: 0.8 },
    { path: "/legal/terms", priority: 0.2 },
    { path: "/legal/privacy", priority: 0.2 },
  ];

  return pages.map((page) => ({
    url: `${SITE_URL}${page.path}`,
    lastModified: new Date(),
    changeFrequency: "weekly" as const,
    priority: page.priority,
  }));
}
