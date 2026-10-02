import { MarketingFooter, MarketingHeader } from "@/components/marketing-shell";

/**
 * Marketing shell layout.
 *
 * Public pages are indexable by default here, which the app group turns back
 * off for signed-in routes. Route groups do not nest, so the document tags stay
 * in the root layout.
 */
export default function MarketingLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <MarketingHeader />
      <main className="marketing-main">{children}</main>
      <MarketingFooter />
    </>
  );
}
