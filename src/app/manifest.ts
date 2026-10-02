import type { MetadataRoute } from "next";
import { BRAND, DESCRIPTION } from "@/lib/brand";

/**
 * Web app manifest.
 *
 * Makes the PWA installable, which was the original goal for shipping this
 * without an app store. The icons are static and served from `/public`.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND,
    short_name: "Techia SEO",
    description: DESCRIPTION,
    start_url: "/app",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#0b0d12",
    theme_color: "#0b0d12",
    categories: ["productivity", "business", "utilities"],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}
