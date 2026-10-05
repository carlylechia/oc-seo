import { ImageResponse } from "next/og";
import { BRAND, TAGLINE } from "@/lib/brand";

/**
 * Social card, generated at build time.
 *
 * Generated rather than a PNG in the repo so the tagline is never out of date:
 * editing one string in `brand.ts` updates the card, and a checked-in image
 * would silently drift from the copy it advertises.
 *
 * Satori (which backs `next/og`) has a built-in font, so this needs no font
 * file and no network access at build time — worth having given how unreliable
 * the npm and Google Fonts connections have been on this machine.
 */

export const alt = `${BRAND} — ${TAGLINE}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0b0d12",
          padding: 80,
          fontFamily: "sans-serif",
        }}
      >
        {/* Brand row: the mark, drawn rather than loaded, for the same reason
            as the icon — no extra request and no asset to go missing. */}
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 16,
              background: "#5b8cff",
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              gap: 5,
              padding: 14,
            }}
          >
            <div style={{ width: 8, height: 16, background: "#fff", opacity: 0.55, borderRadius: 4 }} />
            <div style={{ width: 8, height: 26, background: "#fff", opacity: 0.8, borderRadius: 4 }} />
            <div style={{ width: 8, height: 36, background: "#fff", borderRadius: 4 }} />
          </div>
          <div style={{ fontSize: 34, color: "#e7eaf0", letterSpacing: -0.5 }}>
            teChia SEO
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
          <div
            style={{
              fontSize: 84,
              fontWeight: 700,
              color: "#ffffff",
              letterSpacing: -2,
              lineHeight: 1.05,
            }}
          >
            {TAGLINE}
          </div>
          <div style={{ fontSize: 32, color: "#8b95a8", lineHeight: 1.35, maxWidth: 900 }}>
            Crawl any site, connect Search Console, and rank every fix by the
            traffic it recovers per hour of your time.
          </div>
        </div>
      </div>
    ),
    size,
  );
}
