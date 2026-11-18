import { Skeleton } from "@/components/skeleton";

/**
 * Pending state for a site workspace — the panel rail, the score and the
 * priority list are what arrive, so that is what is drawn. The shape matters:
 * a skeleton that has nothing in common with the page underneath reads as a
 * different page flashing by.
 */
export default function SiteLoading() {
  return (
    <div className="container" aria-busy="true" aria-label="Loading site">
      <div className="skeleton-stack" style={{ marginTop: 28 }}>
        <Skeleton variant="title" />
        <Skeleton variant="short" />
        <div style={{ height: 14 }} />
        <div className="overview-grid">
          <div className="skeleton skeleton-block" />
          <div className="skeleton skeleton-block" />
          <div className="skeleton skeleton-block" />
        </div>
        <Skeleton variant="block" />
        <Skeleton />
        <Skeleton />
        <Skeleton variant="short" />
      </div>
    </div>
  );
}
