import { Skeleton } from "@/components/skeleton";

/**
 * Route-level pending state for the whole app group.
 *
 * The global fetch bar already says "a request is in flight"; this says what is
 * being waited for when the *route* itself is slow — the shell is there, the
 * content is not yet. Same skeleton language as the empty states, so a slow
 * page and a new page look like the same product.
 */
export default function AppLoading() {
  return (
    <div className="container" aria-busy="true" aria-label="Loading page">
      <div className="skeleton-stack" style={{ marginTop: 28 }}>
        <Skeleton variant="title" />
        <Skeleton />
        <Skeleton variant="short" />
        <div style={{ height: 20 }} />
        <Skeleton variant="block" />
        <Skeleton variant="block" />
      </div>
    </div>
  );
}
