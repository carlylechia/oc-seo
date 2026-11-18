import { Skeleton } from "@/components/skeleton";

/** Pending state for a technical audit report: score card, then findings. */
export default function AuditLoading() {
  return (
    <div className="container" aria-busy="true" aria-label="Loading audit">
      <div className="skeleton-stack" style={{ marginTop: 28 }}>
        <Skeleton variant="title" />
        <Skeleton variant="short" />
        <div style={{ height: 14 }} />
        <div className="skeleton skeleton-block" />
        <Skeleton variant="short" />
        <Skeleton />
        <Skeleton />
        <Skeleton variant="short" />
        <Skeleton variant="block" />
      </div>
    </div>
  );
}
