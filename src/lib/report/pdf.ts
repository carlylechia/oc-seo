import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import type { ReportModel, ReportIssueGroup, ReportOpportunity, ReportKeyword, ReportCompetitor, ReportStrategy } from "./model";
import type { Severity } from "@/lib/audit/types";

/**
 * The PDF renderer for the client-facing SEO report.
 *
 * ## Why pdf-lib rather than a headless browser
 *
 * The obvious way to turn a report into a PDF is to print the existing page
 * with Chromium. That means shipping a browser to a serverless function, and on
 * this deployment it would add hundreds of megabytes and a cold-start problem to
 * every download. pdf-lib is pure JavaScript, has no data files to trace, and
 * produces the same bytes every time — which matters because a report a client
 * keeps for a year should not depend on a browser version.
 *
 * ## Why there is a small layout engine here
 *
 * PDF has no concept of a paragraph. Text is placed at coordinates, so wrapping,
 * page breaks and keeping a heading with its body are ours to do. The `Layout`
 * class below is deliberately tiny and local: it knows about fonts, vertical
 * space and page boundaries, and nothing about SEO. Everything above it composes
 * sections from the model.
 *
 * ## Encoding, honestly
 *
 * The standard PDF fonts use WinAnsi. That covers English and Western European
 * text, including the curly quotes and dashes this product writes, but not
 * arbitrary scripts. `winAnsi` replaces anything outside that range rather than
 * letting pdf-lib throw mid-render: a missing glyph is a cosmetic defect, a
 * failed download is not.
 */

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const HEADER_Y = PAGE.height - 30;
const CONTENT_TOP = PAGE.height - 64;
const CONTENT_BOTTOM = 58;
const FOOTER_Y = 30;

const C = {
  ink: rgb(0.059, 0.09, 0.165),
  muted: rgb(0.357, 0.42, 0.51),
  faint: rgb(0.58, 0.64, 0.72),
  accent: rgb(0.169, 0.361, 0.902),
  accentSoft: rgb(0.933, 0.953, 1),
  line: rgb(0.886, 0.91, 0.949),
  inset: rgb(0.973, 0.98, 0.988),
  good: rgb(0.082, 0.502, 0.239),
  warn: rgb(0.706, 0.325, 0.035),
} as const;

const SEVERITY_COLOURS: Record<Severity, { ink: RGB; soft: RGB }> = {
  CRITICAL: { ink: rgb(0.863, 0.149, 0.149), soft: rgb(0.996, 0.949, 0.949) },
  HIGH: { ink: rgb(0.761, 0.255, 0.027), soft: rgb(1, 0.969, 0.929) },
  MEDIUM: { ink: rgb(0.706, 0.325, 0.035), soft: rgb(1, 0.984, 0.922) },
  LOW: { ink: rgb(0.012, 0.412, 0.631), soft: rgb(0.941, 0.976, 1) },
  INFO: { ink: rgb(0.357, 0.42, 0.51), soft: rgb(0.945, 0.961, 0.976) },
};

/** Characters WinAnsi can encode, plus the typographic ones the app writes. */
const EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";

/**
 * Make a string safe for a standard PDF font.
 *
 * Whitespace is normalised rather than dropped: a newline inside a title is a
 * line break, and a tab is a space. Everything unrepresentable becomes "?" so
 * the reader can see that something was there.
 */
export function winAnsi(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === "\n") out += "\n";
    else if (char === "\t") out += " ";
    else if (char === "\r") continue;
    else if (code >= 32 && code <= 126) out += char;
    else if (code >= 160 && code <= 255) out += char;
    else if (EXTRA.includes(char)) out += char;
    else out += "?";
  }
  return out;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
}

interface TextOptions {
  size?: number;
  lineHeight?: number;
  colour?: RGB;
  font?: PDFFont;
  indent?: number;
  width?: number;
}

/**
 * A deliberately small vertical-flow layout engine.
 *
 * Every method returns the height it consumed, and every method calls `ensure`
 * first, so a caller never has to know where a page ends. That is the whole
 * contract: compose sections top to bottom, and the engine decides when to turn
 * the page.
 */
class Layout {
  readonly pages: PDFPage[] = [];
  private page: PDFPage;
  private y = CONTENT_TOP;

  constructor(
    private readonly doc: PDFDocument,
    private readonly fonts: Fonts,
    private readonly siteLabel: string,
  ) {
    this.page = this.addPage();
  }

  private addPage(): PDFPage {
    const page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(page);
    this.y = CONTENT_TOP;

    page.drawText(winAnsi("teChia SEO"), {
      x: MARGIN,
      y: HEADER_Y,
      size: 8.5,
      font: this.fonts.bold,
      color: C.accent,
    });
    const label = winAnsi(this.siteLabel);
    const width = this.fonts.regular.widthOfTextAtSize(label, 8.5);
    page.drawText(label, {
      x: PAGE.width - MARGIN - width,
      y: HEADER_Y,
      size: 8.5,
      font: this.fonts.regular,
      color: C.faint,
    });
    page.drawLine({
      start: { x: MARGIN, y: HEADER_Y - 8 },
      end: { x: PAGE.width - MARGIN, y: HEADER_Y - 8 },
      thickness: 0.6,
      color: C.line,
    });

    return page;
  }

  /** Start a new page, even if the current one has room. Used between sections. */
  pageBreak(): void {
    this.page = this.addPage();
  }

  /** Guarantee `height` points of room, turning the page if needed. */
  ensure(height: number): void {
    if (this.y - height < CONTENT_BOTTOM) {
      this.page = this.addPage();
    }
  }

  spacer(height: number): void {
    this.y -= height;
  }

  rule(colour: RGB = C.line): void {
    this.ensure(10);
    this.y -= 6;
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: PAGE.width - MARGIN, y: this.y },
      thickness: 0.6,
      color: colour,
    });
    this.y -= 6;
  }

  /** Wrap a string to a width, preserving explicit newlines. */
  private wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];

    for (const paragraph of winAnsi(text).split("\n")) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        lines.push("");
        continue;
      }

      let line = "";
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          line = candidate;
          continue;
        }

        if (line) lines.push(line);

        // A single word wider than the column (a long URL, usually). Break it by
        // character rather than letting it run into the margin.
        if (font.widthOfTextAtSize(word, size) > width) {
          let chunk = "";
          for (const char of word) {
            if (font.widthOfTextAtSize(chunk + char, size) > width) {
              lines.push(chunk);
              chunk = char;
            } else {
              chunk += char;
            }
          }
          line = chunk;
        } else {
          line = word;
        }
      }

      if (line) lines.push(line);
    }

    return lines;
  }

  text(value: string, options: TextOptions = {}): number {
    const size = options.size ?? 9.5;
    const lineHeight = options.lineHeight ?? size * 1.45;
    const font = options.font ?? this.fonts.regular;
    const colour = options.colour ?? C.ink;
    const indent = options.indent ?? 0;
    const width = options.width ?? CONTENT_WIDTH - indent;

    const lines = this.wrap(value, font, size, width);
    for (const line of lines) {
      this.ensure(lineHeight);
      if (line.length > 0) {
        this.page.drawText(line, {
          x: MARGIN + indent,
          y: this.y - size,
          size,
          font,
          color: colour,
        });
      }
      this.y -= lineHeight;
    }

    return lines.length * lineHeight;
  }

  heading(value: string, size = 15): void {
    this.ensure(size + 24);
    this.spacer(10);
    this.text(value, { size, font: this.fonts.bold, colour: C.ink, lineHeight: size * 1.3 });
    this.spacer(4);
  }

  subheading(value: string): void {
    this.ensure(22);
    this.spacer(6);
    this.text(value, { size: 10.5, font: this.fonts.bold, colour: C.ink, lineHeight: 15 });
    this.spacer(2);
  }

  paragraph(value: string, colour: RGB = C.muted): void {
    this.text(value, { size: 9.5, colour, lineHeight: 14 });
    this.spacer(4);
  }

  bullet(value: string, indent = 10): void {
    const lineHeight = 13.5;
    this.ensure(lineHeight);
    this.page.drawText(winAnsi("•"), {
      x: MARGIN + indent,
      y: this.y - 9,
      size: 9.5,
      font: this.fonts.regular,
      color: C.accent,
    });
    this.text(value, { size: 9.5, indent: indent + 12, lineHeight, colour: C.ink });
  }

  numbered(index: number, value: string): void {
    const lineHeight = 13.5;
    this.ensure(lineHeight);
    const label = `${index}.`;
    this.page.drawText(label, {
      x: MARGIN,
      y: this.y - 9,
      size: 9.5,
      font: this.fonts.bold,
      color: C.accent,
    });
    this.text(value, { size: 9.5, indent: 18, lineHeight, colour: C.ink });
  }

  /** A filled label. Used for severity and source, never as decoration. */
  pill(label: string, colour: RGB, background: RGB, x: number, y: number): void {
    const size = 7;
    const paddingX = 5;
    const width = this.fonts.bold.widthOfTextAtSize(label, size) + paddingX * 2;
    this.page.drawRectangle({
      x,
      y: y - 2,
      width,
      height: 12,
      color: background,
    });
    this.page.drawText(label, {
      x: x + paddingX,
      y: y + 1,
      size,
      font: this.fonts.bold,
      color: colour,
    });
  }

  pillWidth(label: string): number {
    return this.fonts.bold.widthOfTextAtSize(label, 7) + 10;
  }

  /** Raw access for the few places that draw a panel rather than flowing text. */
  draw(block: (page: PDFPage, y: number) => number): void {
    const used = block(this.page, this.y);
    this.y -= used;
  }

  get cursor(): number {
    return this.y;
  }

  set cursor(value: number) {
    this.y = value;
  }

  get fontSet(): Fonts {
    return this.fonts;
  }

  finishFooter(): void {
    const total = this.pages.length;
    this.pages.forEach((page, index) => {
      page.drawLine({
        start: { x: MARGIN, y: FOOTER_Y + 12 },
        end: { x: PAGE.width - MARGIN, y: FOOTER_Y + 12 },
        thickness: 0.6,
        color: C.line,
      });
      page.drawText(winAnsi("Generated by teChia SEO"), {
        x: MARGIN,
        y: FOOTER_Y,
        size: 7.5,
        font: this.fonts.regular,
        color: C.faint,
      });
      const label = winAnsi(`Page ${index + 1} of ${total}`);
      const width = this.fonts.regular.widthOfTextAtSize(label, 7.5);
      page.drawText(label, {
        x: PAGE.width - MARGIN - width,
        y: FOOTER_Y,
        size: 7.5,
        font: this.fonts.regular,
        color: C.faint,
      });
    });
  }
}

function formatDate(value: Date): string {
  return value.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function toneColour(tone: string): RGB {
  if (tone === "good") return C.good;
  if (tone === "warn") return C.warn;
  return SEVERITY_COLOURS.CRITICAL.ink;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function drawScorePanel(layout: Layout, model: ReportModel): void {
  layout.ensure(104);

  layout.draw((page, y) => {
    const height = 92;
    page.drawRectangle({
      x: MARGIN,
      y: y - height,
      width: CONTENT_WIDTH,
      height,
      color: C.inset,
      borderColor: C.line,
      borderWidth: 0.6,
    });

    const score = model.crawl?.score ?? null;
    const band = model.crawl?.band ?? null;
    const scoreText = score === null ? "—" : String(score);
    page.drawText(scoreText, {
      x: MARGIN + 18,
      y: y - 54,
      size: 36,
      font: layout.fontSet.bold,
      color: band ? toneColour(band.tone) : C.faint,
    });
    const scoreWidth = layout.fontSet.bold.widthOfTextAtSize(scoreText, 36);
    page.drawText(winAnsi("/ 100"), {
      x: MARGIN + 22 + scoreWidth,
      y: y - 50,
      size: 9,
      font: layout.fontSet.regular,
      color: C.faint,
    });
    page.drawText(winAnsi(band ? `${band.label} — technical health` : "Not yet audited"), {
      x: MARGIN + 18,
      y: y - 70,
      size: 8.5,
      font: layout.fontSet.bold,
      color: band ? toneColour(band.tone) : C.faint,
    });

    const dividerX = MARGIN + 150;
    page.drawLine({
      start: { x: dividerX, y: y - 16 },
      end: { x: dividerX, y: y - height + 16 },
      thickness: 0.6,
      color: C.line,
    });

    const rightX = dividerX + 18;
    if (model.crawl) {
      page.drawText(winAnsi(`${plural(model.crawl.pagesCrawled, "page")} crawled`), {
        x: rightX,
        y: y - 32,
        size: 10,
        font: layout.fontSet.bold,
        color: C.ink,
      });
      const detail =
        model.crawl.pagesFailed > 0
          ? `${model.crawl.pagesFailed} could not be fetched`
          : "All requested pages were readable";
      page.drawText(winAnsi(detail), {
        x: rightX,
        y: y - 47,
        size: 8.5,
        font: layout.fontSet.regular,
        color: C.muted,
      });
      page.drawText(winAnsi(`Crawled ${formatDate(model.crawl.createdAt)}`), {
        x: rightX,
        y: y - 61,
        size: 8.5,
        font: layout.fontSet.regular,
        color: C.muted,
      });
      page.drawText(
        winAnsi(
          `${plural(model.counts.issues, "finding")} across ${plural(model.counts.rules, "check")}`,
        ),
        {
          x: rightX,
          y: y - 75,
          size: 8.5,
          font: layout.fontSet.regular,
          color: C.muted,
        },
      );
    } else {
      page.drawText(winAnsi("No crawl has completed yet"), {
        x: rightX,
        y: y - 38,
        size: 10,
        font: layout.fontSet.bold,
        color: C.ink,
      });
      page.drawText(winAnsi("Run an audit to give this report its evidence."), {
        x: rightX,
        y: y - 53,
        size: 8.5,
        font: layout.fontSet.regular,
        color: C.muted,
      });
    }

    return height + 14;
  });
}

function drawSeverityChips(layout: Layout, model: ReportModel): void {
  if (model.counts.bySeverity.length === 0) return;

  layout.ensure(26);
  layout.draw((page, y) => {
    let x = MARGIN;
    for (const { severity, count } of model.counts.bySeverity) {
      const colours = SEVERITY_COLOURS[severity];
      const label = `${count} ${severity}`;
      const width = layout.pillWidth(label);
      layout.pill(label, colours.ink, colours.soft, x, y - 4);
      x += width + 6;
    }
    return 22;
  });
}

function drawFinding(layout: Layout, group: ReportIssueGroup): void {
  layout.ensure(58);

  layout.draw((page, y) => {
    const colours = SEVERITY_COLOURS[group.severity];
    layout.pill(group.severity, colours.ink, colours.soft, MARGIN, y - 9);

    const code = winAnsi(group.ruleCode);
    const width = layout.fontSet.regular.widthOfTextAtSize(code, 7.5);
    page.drawText(code, {
      x: PAGE.width - MARGIN - width,
      y: y - 8,
      size: 7.5,
      font: layout.fontSet.regular,
      color: C.faint,
    });
    return 17;
  });

  layout.text(group.message, {
    size: 9.5,
    font: layout.fontSet.bold,
    lineHeight: 13,
  });
  layout.text(
    group.count > 1 ? `Found on ${plural(group.count, "page")}` : "Found on one page",
    { size: 8, colour: C.muted, lineHeight: 11 },
  );

  for (const evidence of group.evidence.slice(0, 3)) {
    layout.text(evidence, { size: 8, colour: C.muted, indent: 10, lineHeight: 11 });
  }

  if (group.pages.length > 0) {
    const shown = group.pages.slice(0, 3);
    for (const url of shown) {
      layout.text(url.replace(/^https?:\/\//, ""), {
        size: 7.5,
        colour: C.faint,
        indent: 10,
        lineHeight: 10,
      });
    }
    if (group.pages.length > shown.length) {
      layout.text(`+ ${group.pages.length - shown.length} more pages`, {
        size: 7.5,
        colour: C.faint,
        indent: 10,
        lineHeight: 10,
      });
    }
  }

  layout.spacer(4);
  layout.rule();
}

function drawOpportunity(layout: Layout, opportunity: ReportOpportunity): void {
  layout.ensure(76);

  layout.draw((page, y) => {
    const score = `${Math.round(opportunity.score)}/100`;
    const width = layout.fontSet.bold.widthOfTextAtSize(score, 9);
    page.drawText(score, {
      x: PAGE.width - MARGIN - width,
      y: y - 10,
      size: 9,
      font: layout.fontSet.bold,
      color: C.accent,
    });
    page.drawText(winAnsi(opportunity.type.replace(/_/g, " ").toLowerCase()), {
      x: MARGIN,
      y: y - 10,
      size: 7,
      font: layout.fontSet.bold,
      color: C.faint,
    });
    return 18;
  });

  layout.text(opportunity.title, {
    size: 10,
    font: layout.fontSet.bold,
    lineHeight: 14,
  });
  layout.text(opportunity.rationale, { size: 8.5, colour: C.muted, lineHeight: 12 });

  const stats = [
    `${opportunity.impressions.toLocaleString("en-GB")} impressions/mo`,
    `${opportunity.clicks.toLocaleString("en-GB")} clicks now`,
    `+${opportunity.estimatedMonthlyClicks.toLocaleString("en-GB")} estimated/mo`,
  ].join("   ·   ");
  layout.text(stats, { size: 8, colour: C.muted, lineHeight: 11 });

  layout.spacer(2);
  layout.text(`Do this: ${opportunity.action}`, {
    size: 8.5,
    colour: C.ink,
    lineHeight: 12,
  });

  if (opportunity.pages.length > 0) {
    layout.text(opportunity.pages.slice(0, 3).join("   ·   "), {
      size: 7.5,
      colour: C.faint,
      lineHeight: 10,
    });
  }

  layout.spacer(4);
  layout.rule();
}

function drawKeyword(layout: Layout, keyword: ReportKeyword): void {
  layout.ensure(54);

  const sourceLabel =
    keyword.source === "GSC"
      ? "Search Console"
      : keyword.source === "SUGGEST"
        ? "Autocomplete"
        : "Crawl hypothesis";

  layout.draw((page, y) => {
    const score = `${Math.round(keyword.score)}/100`;
    const width = layout.fontSet.bold.widthOfTextAtSize(score, 8.5);
    page.drawText(score, {
      x: PAGE.width - MARGIN - width,
      y: y - 10,
      size: 8.5,
      font: layout.fontSet.bold,
      color: C.accent,
    });
    page.drawText(winAnsi(sourceLabel), {
      x: MARGIN,
      y: y - 10,
      size: 7,
      font: layout.fontSet.bold,
      color: keyword.source === "GSC" ? C.good : C.faint,
    });
    return 17;
  });

  layout.text(keyword.phrase, {
    size: 9.5,
    font: layout.fontSet.bold,
    lineHeight: 13,
  });
  layout.text(keyword.rationale, { size: 8, colour: C.muted, lineHeight: 11 });
  layout.text(`Do this: ${keyword.actionText}`, {
    size: 8,
    colour: C.ink,
    lineHeight: 11,
  });

  if (keyword.source === "GSC") {
    const position =
      keyword.position === null ? "not ranking" : `position ${keyword.position.toFixed(1)}`;
    const recoverable =
      keyword.estimatedMonthlyClicks === null
        ? "not estimated"
        : `+${keyword.estimatedMonthlyClicks.toLocaleString("en-GB")}/mo recoverable`;
    layout.text(
      `${keyword.impressions.toLocaleString("en-GB")} impressions   ·   ${keyword.clicks.toLocaleString("en-GB")} clicks   ·   ${position}   ·   ${recoverable}`,
      { size: 7.5, colour: C.faint, lineHeight: 10 },
    );
  }

  layout.spacer(3);
  layout.rule();
}

function drawCompetitor(layout: Layout, competitor: ReportCompetitor): void {
  layout.ensure(46);

  layout.draw((page, y) => {
    page.drawText(winAnsi(competitor.label), {
      x: MARGIN,
      y: y - 11,
      size: 9.5,
      font: layout.fontSet.bold,
      color: C.ink,
    });
    const score =
      competitor.score === null ? "no score" : `score ${competitor.score}/100`;
    const detail = `${score}   ·   ${plural(competitor.pagesCrawled, "page")} crawled`;
    const width = layout.fontSet.regular.widthOfTextAtSize(winAnsi(detail), 8);
    page.drawText(winAnsi(detail), {
      x: PAGE.width - MARGIN - width,
      y: y - 10,
      size: 8,
      font: layout.fontSet.regular,
      color: C.muted,
    });
    return 20;
  });

  for (const headline of competitor.headlines) {
    layout.bullet(headline);
  }
  if (competitor.caveat) {
    layout.text(competitor.caveat, { size: 8, colour: C.muted, lineHeight: 11 });
  }
  layout.spacer(4);
  layout.rule();
}

function drawStrategy(layout: Layout, strategy: ReportStrategy): void {
  layout.heading("Strategy plan");
  layout.text(
    `Generated ${formatDate(strategy.createdAt)}${strategy.model ? ` · ${strategy.model}` : ""}`,
    { size: 8, colour: C.faint, lineHeight: 11 },
  );
  layout.spacer(2);
  layout.paragraph(strategy.summary, C.ink);

  if (strategy.briefs.length > 0) {
    layout.subheading("Recommended order of work");
    strategy.briefs.forEach((brief, index) => {
      layout.ensure(48);
      layout.numbered(index + 1, brief.headline);
      layout.text(
        `${brief.effort.replace(/_/g, " ").toLowerCase()} · ${brief.confidence}% confidence`,
        { size: 7.5, colour: C.faint, indent: 18, lineHeight: 10 },
      );
      layout.text(brief.change, { size: 8.5, colour: C.ink, indent: 18, lineHeight: 12 });
      layout.text(brief.impact, { size: 8, colour: C.muted, indent: 18, lineHeight: 11 });
      if (brief.urls.length > 0) {
        layout.text(brief.urls.slice(0, 3).join("   ·   "), {
          size: 7.5,
          colour: C.faint,
          indent: 18,
          lineHeight: 10,
        });
      }
      layout.spacer(4);
    });
  }

  if (strategy.declined.length > 0) {
    layout.subheading("What this plan deliberately did not recommend");
    for (const item of strategy.declined) {
      layout.bullet(`${item.recommendation} — ${item.reason}`);
    }
    layout.spacer(4);
  }

  if (strategy.dataGaps.length > 0) {
    layout.subheading("What the plan could not know");
    for (const gap of strategy.dataGaps) {
      layout.bullet(gap);
    }
  }
}

/**
 * Render the whole report to PDF bytes.
 *
 * The order is the argument: score and shortlist first, then evidence, then the
 * measured and hypothesised opportunities, then context. A reader who stops
 * after page one has still seen the number and what to do about it.
 */
export async function renderReportPdf(model: ReportModel): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(winAnsi(`${model.site.hostname} — SEO report`));
  doc.setAuthor(winAnsi(model.brand));
  doc.setSubject(
    winAnsi(
      `Technical SEO audit${model.crawl?.score === null || model.crawl === null ? "" : `, score ${model.crawl.score}/100`}`,
    ),
  );
  doc.setCreator(winAnsi(`${model.company} · ${model.brand}`));
  doc.setProducer(winAnsi(model.brand));

  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    italic: await doc.embedFont(StandardFonts.HelveticaOblique),
  };

  const layout = new Layout(doc, fonts, model.site.hostname);

  layout.text("SEO REPORT", {
    size: 8,
    font: fonts.bold,
    colour: C.accent,
    lineHeight: 11,
  });
  layout.text(model.site.name?.trim() || model.site.hostname, {
    size: 24,
    font: fonts.bold,
    lineHeight: 29,
  });
  layout.text(model.site.origin, { size: 9.5, colour: C.muted, lineHeight: 13 });
  layout.text(`Prepared ${formatDate(model.generatedAt)}`, {
    size: 8.5,
    colour: C.faint,
    lineHeight: 12,
  });
  layout.spacer(6);

  drawScorePanel(layout, model);

  layout.heading("Executive summary");
  if (!model.crawl) {
    layout.paragraph(
      "No crawl has completed for this site yet, so there is no score to report. Everything below is the context we hold; run an audit to turn it into evidence.",
    );
  } else {
    const score = model.crawl.score;
    const band = model.crawl.band.label.toLowerCase();
    layout.paragraph(
      score === null
        ? `We crawled ${plural(model.crawl.pagesCrawled, "page")} but could not calculate a score. That is not a score of zero — the crawl did not collect enough readable evidence to judge the site.`
        : `${model.site.hostname} scored ${score}/100 (${band}) across ${plural(model.crawl.pagesCrawled, "page")}. We found ${plural(model.counts.issues, "finding")} across ${plural(model.counts.rules, "distinct check")}.`,
    );
  }

  if (model.crawl?.status && model.crawl.status !== "COMPLETE") {
    layout.paragraph(
      `The most recent crawl finished with status ${model.crawl.status.toLowerCase()}. Treat the findings below as incomplete rather than as the final word on the site.`,
    );
  }

  drawSeverityChips(layout, model);

  if (model.topActions.length > 0) {
    layout.subheading("Start here");
    model.topActions.forEach((action, index) => {
      layout.numbered(index + 1, action);
    });
    layout.spacer(4);
  }

  layout.heading("Technical audit");
  if (!model.crawl) {
    layout.paragraph("No crawl has run yet.");
  } else if (model.technical.length === 0) {
    layout.paragraph(
      "Nothing was flagged on this crawl. On a small crawl that is worth reading as “not enough pages to be confident” rather than “nothing is wrong” — a larger site usually surfaces more.",
    );
  } else {
    layout.paragraph(
      `${plural(model.technical.length, "distinct issue")}, most severe first. Where a check fired on more than one page it is listed once with a count and the pages it affected.`,
    );
    for (const group of model.technical) {
      drawFinding(layout, group);
    }
  }

  if (model.opportunities.length > 0) {
    layout.heading("Prioritised opportunities");
    layout.paragraph(
      "Ranked by the traffic each fix should recover against the evidence in Search Console. The estimate is arithmetic from published CTR benchmarks, not a promise.",
    );
    for (const opportunity of model.opportunities) {
      drawOpportunity(layout, opportunity);
    }
  }

  if (model.keywords.length > 0) {
    layout.heading("Keyword opportunities");
    layout.paragraph(
      "Measured queries come first. Phrases marked as crawl hypotheses come from the site's own copy and carry no search-volume evidence — they are suggestions to investigate, not findings.",
    );
    for (const keyword of model.keywords) {
      drawKeyword(layout, keyword);
    }
  }

  if (model.competitors.length > 0) {
    layout.heading("Competitors");
    layout.paragraph(
      "Both sides were crawled by the same code and scored by the same rules, so the technical comparison is like-for-like. It compares what each site says it is about; it does not claim to know who ranks.",
    );
    if (model.competitorNote) layout.paragraph(model.competitorNote);
    for (const competitor of model.competitors) {
      drawCompetitor(layout, competitor);
    }
  }

  if (model.strategy) {
    drawStrategy(layout, model.strategy);
  }

  layout.heading("How to read this report");
  for (const limitation of model.limitations) {
    layout.bullet(limitation);
  }
  layout.spacer(6);
  layout.text(
    `Prepared by ${model.brand}, made by ${model.company}.`,
    { size: 8, colour: C.faint, lineHeight: 11 },
  );

  layout.finishFooter();
  return doc.save();
}
