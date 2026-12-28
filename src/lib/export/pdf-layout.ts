import {
  PDFDocument,
  PDFFont,
  PDFPage,
  StandardFonts,
  rgb,
  type RGB,
} from "pdf-lib";

/** US Letter, the size courts in the U.S. expect for filed and handed-up papers. */
export const PAGE_W = 612;
export const PAGE_H = 792;
export const MARGIN_X = 64;
export const MARGIN_TOP = 64;
export const MARGIN_BOTTOM = 72;
export const CONTENT_W = PAGE_W - MARGIN_X * 2;

export const INK = rgb(0.08, 0.08, 0.1);
export const MUTED = rgb(0.38, 0.4, 0.45);
export const RULE = rgb(0.75, 0.77, 0.8);
export const ACCENT = rgb(0.06, 0.24, 0.48);
export const WARN = rgb(0.6, 0.18, 0.1);

export interface Fonts {
  body: PDFFont;
  bodyBold: PDFFont;
  bodyItalic: PDFFont;
  sans: PDFFont;
  sansBold: PDFFont;
  mono: PDFFont;
}

export async function embedFonts(doc: PDFDocument): Promise<Fonts> {
  return {
    body: await doc.embedFont(StandardFonts.TimesRoman),
    bodyBold: await doc.embedFont(StandardFonts.TimesRomanBold),
    bodyItalic: await doc.embedFont(StandardFonts.TimesRomanItalic),
    sans: await doc.embedFont(StandardFonts.Helvetica),
    sansBold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier),
  };
}

const CHAR_FALLBACKS: Record<string, string> = {
  "→": "->",
  "←": "<-",
  "✓": "[x]",
  "✔": "[x]",
  "✗": "[ ]",
  "☐": "[ ]",
  "☑": "[x]",
  "−": "-",
  " ": " ",
  " ": " ",
  "​": "",
  "﻿": "",
  "≤": "<=",
  "≥": ">=",
};

const encodableCache = new WeakMap<PDFFont, Map<string, boolean>>();

function canEncode(font: PDFFont, ch: string): boolean {
  let cache = encodableCache.get(font);
  if (!cache) {
    cache = new Map();
    encodableCache.set(font, cache);
  }
  const hit = cache.get(ch);
  if (hit !== undefined) return hit;
  let ok = true;
  try {
    font.encodeText(ch);
  } catch {
    ok = false;
  }
  cache.set(ch, ok);
  return ok;
}

/**
 * The standard PDF fonts only cover WinAnsi. Uploaded evidence routinely holds
 * characters outside it (arrows, emoji, CJK), which would make pdf-lib throw and
 * fail the whole export, so they are mapped to a close ASCII form or "?".
 */
export function sanitizeText(font: PDFFont, text: string): string {
  let out = "";
  for (const ch of text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ")) {
    if (ch === "\n") {
      out += ch;
      continue;
    }
    if (canEncode(font, ch)) {
      out += ch;
      continue;
    }
    const fallback = CHAR_FALLBACKS[ch];
    if (fallback !== undefined) {
      out += fallback;
      continue;
    }
    const stripped = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
    out += stripped && stripped !== ch && [...stripped].every((c) => canEncode(font, c))
      ? stripped
      : "?";
  }
  return out;
}

/** Word-wraps text to a width, breaking words that are longer than a line. */
export function wrapText(
  font: PDFFont,
  text: string,
  size: number,
  maxWidth: number
): string[] {
  const clean = sanitizeText(font, text);
  const lines: string[] = [];
  for (const paragraph of clean.split("\n")) {
    const words = paragraph.split(/ +/);
    let line = "";
    for (const rawWord of words) {
      let word = rawWord;
      while (font.widthOfTextAtSize(word, size) > maxWidth) {
        // Hard-break an overlong token (URLs, hashes) across lines.
        let cut = word.length - 1;
        while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > maxWidth) cut--;
        if (line) {
          lines.push(line);
          line = "";
        }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface TextOpts {
  size?: number;
  font?: PDFFont;
  color?: RGB;
  indent?: number;
  after?: number;
  lineHeight?: number;
  align?: "left" | "center";
}

/** A top-to-bottom text flow that adds pages as it runs out of room. */
export class FlowWriter {
  page!: PDFPage;
  y = 0;

  constructor(
    readonly doc: PDFDocument,
    readonly fonts: Fonts
  ) {}

  newPage(): number {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - MARGIN_TOP;
    return this.doc.getPageCount() - 1;
  }

  /** Starts a new page unless `height` still fits on the current one. */
  ensure(height: number) {
    if (this.y - height < MARGIN_BOTTOM) this.newPage();
  }

  space(h: number) {
    this.y -= h;
  }

  text(text: string, opts: TextOpts = {}) {
    const size = opts.size ?? 11;
    const font = opts.font ?? this.fonts.body;
    const indent = opts.indent ?? 0;
    const lh = opts.lineHeight ?? size * 1.38;
    const width = CONTENT_W - indent;
    for (const line of wrapText(font, text, size, width)) {
      this.ensure(lh);
      const x =
        opts.align === "center"
          ? (PAGE_W - font.widthOfTextAtSize(line, size)) / 2
          : MARGIN_X + indent;
      this.page.drawText(line, {
        x,
        y: this.y - size,
        size,
        font,
        color: opts.color ?? INK,
      });
      this.y -= lh;
    }
    this.y -= opts.after ?? 4;
  }

  heading(text: string, level: 1 | 2 | 3 = 1) {
    const size = level === 1 ? 15 : level === 2 ? 12.5 : 11;
    // Keep a heading with at least a few lines of what follows it.
    this.ensure(size * 1.4 + 48);
    if (level === 1) this.space(4);
    this.text(level === 1 ? text.toUpperCase() : text, {
      size,
      font: this.fonts.sansBold,
      color: level === 3 ? INK : ACCENT,
      after: level === 1 ? 2 : 3,
    });
    if (level === 1) {
      this.rule();
      this.space(6);
    }
  }

  rule(color: RGB = RULE) {
    this.ensure(6);
    this.page.drawLine({
      start: { x: MARGIN_X, y: this.y },
      end: { x: PAGE_W - MARGIN_X, y: this.y },
      thickness: 0.75,
      color,
    });
    this.y -= 4;
  }

  bullet(text: string, opts: TextOpts & { marker?: string } = {}) {
    const size = opts.size ?? 11;
    const font = opts.font ?? this.fonts.body;
    const indent = opts.indent ?? 0;
    const markerText = opts.marker ?? "•";
    const markerW = Math.max(12, font.widthOfTextAtSize(`${markerText} `, size) + 2);
    const lh = opts.lineHeight ?? size * 1.38;
    const lines = wrapText(font, text, size, CONTENT_W - indent - markerW);
    lines.forEach((line, i) => {
      this.ensure(lh);
      if (i === 0) {
        this.page.drawText(sanitizeText(font, markerText), {
          x: MARGIN_X + indent,
          y: this.y - size,
          size,
          font,
          color: opts.color ?? INK,
        });
      }
      this.page.drawText(line, {
        x: MARGIN_X + indent + markerW,
        y: this.y - size,
        size,
        font,
        color: opts.color ?? INK,
      });
      this.y -= lh;
    });
    this.y -= opts.after ?? 2;
  }

  /** Two-column label/value rows, the value column wrapping. */
  keyValues(rows: Array<[string, string]>, labelWidth = 150, size = 10.5) {
    const lh = size * 1.38;
    for (const [label, value] of rows) {
      const lines = wrapText(this.fonts.body, value || "Not given", size, CONTENT_W - labelWidth);
      this.ensure(lh * Math.min(lines.length, 3));
      this.page.drawText(sanitizeText(this.fonts.sansBold, label), {
        x: MARGIN_X,
        y: this.y - size,
        size: size - 1,
        font: this.fonts.sansBold,
        color: MUTED,
      });
      lines.forEach((line, i) => {
        if (i > 0) this.ensure(lh);
        this.page.drawText(line, {
          x: MARGIN_X + labelWidth,
          y: this.y - size,
          size,
          font: this.fonts.body,
          color: INK,
        });
        this.y -= lh;
      });
      this.y -= 2;
    }
    this.y -= 4;
  }

  /**
   * A simple ruled table. Columns are fractions of the content width; cells wrap
   * and a row moves whole to the next page when it fits on one; a row taller than
   * a page continues across pages. The header repeats on each new page.
   */
  table(
    headers: string[],
    rows: string[][],
    colFractions: number[],
    size = 9.5
  ) {
    const lh = size * 1.32;
    const widths = colFractions.map((f) => f * CONTENT_W);
    const drawHeader = () => {
      this.ensure(lh + 6);
      let x = MARGIN_X;
      headers.forEach((h, i) => {
        this.page.drawText(sanitizeText(this.fonts.sansBold, h), {
          x: x + 2,
          y: this.y - size,
          size: size - 0.5,
          font: this.fonts.sansBold,
          color: MUTED,
        });
        x += widths[i];
      });
      this.y -= lh + 2;
      this.rule();
    };
    drawHeader();
    for (const row of rows) {
      const cellLines = row.map((cell, i) =>
        wrapText(this.fonts.body, cell || "Not given", size, widths[i] - 6)
      );
      const rowLines = Math.max(...cellLines.map((l) => l.length));
      const height = rowLines * lh + 4;
      if (this.y - height < MARGIN_BOTTOM) {
        this.newPage();
        drawHeader();
      }
      // A row taller than a whole page is continued on the next page rather
      // than drawn past the bottom edge, where its text would be lost.
      let from = 0;
      for (;;) {
        const fit = Math.max(1, Math.floor((this.y - MARGIN_BOTTOM - 4) / lh));
        const to = Math.min(rowLines, from + fit);
        let x = MARGIN_X;
        cellLines.forEach((lines, i) => {
          lines.slice(from, to).forEach((line, li) => {
            this.page.drawText(line, {
              x: x + 2,
              y: this.y - size - li * lh,
              size,
              font: this.fonts.body,
              color: INK,
            });
          });
          x += widths[i];
        });
        if (to >= rowLines) {
          this.y -= (to - from) * lh + 4;
          break;
        }
        from = to;
        this.newPage();
        drawHeader();
      }
      this.page.drawLine({
        start: { x: MARGIN_X, y: this.y + 2 },
        end: { x: PAGE_W - MARGIN_X, y: this.y + 2 },
        thickness: 0.4,
        color: RULE,
      });
    }
    this.y -= 8;
  }

  /** A shaded call-out box for warnings and instructions. */
  notice(title: string, body: string, color: RGB = WARN) {
    const size = 10;
    const lh = size * 1.38;
    const lines = wrapText(this.fonts.body, body, size, CONTENT_W - 24);
    const height = 14 + lh + lines.length * lh + 10;
    this.ensure(height);
    const top = this.y;
    this.page.drawRectangle({
      x: MARGIN_X,
      y: top - height,
      width: CONTENT_W,
      height,
      borderColor: color,
      borderWidth: 1,
      color: rgb(0.98, 0.97, 0.95),
    });
    this.page.drawText(sanitizeText(this.fonts.sansBold, title), {
      x: MARGIN_X + 12,
      y: top - 12 - size,
      size,
      font: this.fonts.sansBold,
      color,
    });
    lines.forEach((line, i) => {
      this.page.drawText(line, {
        x: MARGIN_X + 12,
        y: top - 12 - lh - size - i * lh,
        size,
        font: this.fonts.body,
        color: INK,
      });
    });
    this.y = top - height - 10;
  }
}

/** Draws a line of text centred at `y` on any page (used for stamps and covers). */
export function drawCentered(
  page: PDFPage,
  font: PDFFont,
  text: string,
  size: number,
  y: number,
  color: RGB = INK
) {
  const { width } = page.getSize();
  for (const [i, line] of wrapText(font, text, size, width - MARGIN_X * 2).entries()) {
    page.drawText(line, {
      x: (width - font.widthOfTextAtSize(line, size)) / 2,
      y: y - i * size * 1.3,
      size,
      font,
      color,
    });
  }
}
