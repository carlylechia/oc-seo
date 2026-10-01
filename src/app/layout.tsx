import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "OC SEO — automated technical SEO audits",
  description:
    "Crawl any website and get a prioritised list of on-page and technical SEO issues.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="container">
          <header className="site-header">
            <h1>OC SEO</h1>
            <p>Automated technical SEO auditing</p>
          </header>

          <main>{children}</main>

          <footer className="site-footer">
            <p>
              Built for <a href="https://techiadigital.com">Techiadigital</a>.{" "}
              Reports describe issues we can verify from the page source; they
              are not a guarantee of search rankings.
            </p>
            <p className="footer-links">
              <Link href="/legal/terms">Terms</Link> · <Link href="/legal/privacy">Privacy</Link>
            </p>
          </footer>
        </div>
      </body>
    </html>
  );
}