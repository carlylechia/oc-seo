import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/brand";

/**
 * robots.txt
 *
 * Blocks `/app` and the per-site and per-audit routes outright. Those are
 * customer data, they carry `noindex` in their metadata already, and this is the
 * belt to that braces: a crawler that ignores the meta tag still cannot list
 * them.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/app", "/api/", "/sites/", "/audits/", "/gsc/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
