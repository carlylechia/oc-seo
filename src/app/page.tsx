import { AuditForm } from "./audit-form";

export default function Home() {
  return (
    <>
      <section className="hero">
        <h2>Find out what is holding your rankings back</h2>
        <p>
          Enter a website address. We will crawl it, check the pages against
          the technical and on-page factors that affect search visibility, and
          return a prioritised list of what to fix — with the evidence for each
          finding.
        </p>
      </section>

      <AuditForm />

      <p className="form-hint">
        Audits respect <code className="inline">robots.txt</code> and stop at the
        page limit you choose. We do not crawl pages behind a login or from
        private networks.
      </p>
    </>
  );
}