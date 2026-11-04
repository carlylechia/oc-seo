import { NextResponse } from "next/server";
import { getSession, loadOwnedSite } from "@/lib/auth/session";
import { loadSiteReport, reportFilename } from "@/lib/report/model";
import { renderReportPdf } from "@/lib/report/pdf";
import { toSafeErrorMessage } from "@/lib/security/errors";

/**
 * Download a site's complete SEO report as a PDF.
 *
 * ## Authorisation before data
 *
 * `loadOwnedSite` is the tenancy check, and it returns null for both "no such
 * site" and "not yours" on purpose. The report loader itself does no access
 * control, so this route cannot accidentally serve another tenant's Search
 * Console data by forgetting a filter in a query.
 *
 * ## Why the crawl id is optional
 *
 * The workspace wants the latest usable crawl. The audit page wants the specific
 * crawl the reader is looking at, which may be older. Accepting an id keeps one
 * renderer honest for both, and the loader refuses an id belonging to a
 * different site.
 */
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ siteId: string }> },
) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in to download a report." }, { status: 401 });
  }

  const { siteId } = await params;
  const site = await loadOwnedSite<{ id: string; origin: string }>(siteId, {
    id: true,
    origin: true,
  });
  if (!site) {
    return NextResponse.json({ error: "No such site." }, { status: 404 });
  }

  const crawlRunId = new URL(request.url).searchParams.get("crawlRunId");

  try {
    const model = await loadSiteReport({ siteId, crawlRunId });
    if (!model) {
      return NextResponse.json({ error: "No such site." }, { status: 404 });
    }

    const pdf = await renderReportPdf(model);

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${reportFilename(model.site.hostname, model.generatedAt)}"`,
        // A report is a snapshot. Caching it would serve yesterday's score under
        // today's filename, which is exactly the confusion this feature avoids.
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    console.error(
      "Report PDF generation failed:",
      error instanceof Error ? error.message : error,
    );
    return NextResponse.json(
      { error: toSafeErrorMessage(error, "Could not generate that report") },
      { status: 500 },
    );
  }
}
