/*
 * The small part of markdown that Steve writes in. One reader for the chat and
 * for the files he makes, so both show the same thing.
 */

export interface TextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "item"; marker: string; depth: number; text: string }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "rule" };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const ITEM = /^(\s*)(?:([-*•])|(\d{1,3}[.)]))\s+(.+)$/;
const RULE = /^\s*(?:-{3,}|\*{3}|_{3,})\s*$/;
const DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;

export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Marks with nothing between them, which models sometimes leave behind.
    if (!line.replace(/[*_\s]/g, "") && !RULE.test(line)) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({
        type: "heading",
        level: Math.min(3, heading[1].length) as 1 | 2 | 3,
        text: heading[2].replace(/^\*\*(.+)\*\*$/, "$1"),
      });
      continue;
    }
    if (RULE.test(line)) {
      flush();
      blocks.push({ type: "rule" });
      continue;
    }
    if (line.includes("|") && DIVIDER.test(lines[i + 1] ?? "") && lines[i + 1].includes("|")) {
      flush();
      const header = cells(line);
      const rows: string[][] = [];
      i += 2;
      for (; i < lines.length && lines[i].includes("|"); i++) {
        const row = cells(lines[i]);
        rows.push(header.map((_, c) => row[c] ?? ""));
      }
      i--;
      blocks.push({ type: "table", header, rows });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      flush();
      blocks.push({
        type: "item",
        marker: item[2] ? "•" : item[3],
        depth: Math.min(2, Math.floor(item[1].replace(/\t/g, "  ").length / 2)),
        text: item[4],
      });
      continue;
    }
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

/** Bold and italic parts of one line. Anything else stays exactly as written. */
export function parseInline(text: string): TextRun[] {
  const runs: TextRun[] = [];
  const pattern = /\*\*(?=\S)([^*]*[^*\s])\*\*|(?<![\w*])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])/g;
  let from = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > from) runs.push({ text: text.slice(from, m.index) });
    runs.push(m[1] !== undefined ? { text: m[1], bold: true } : { text: m[2], italic: true });
    from = m.index + m[0].length;
  }
  if (from < text.length) runs.push({ text: text.slice(from) });
  return runs;
}

export const plainInline = (text: string) =>
  parseInline(text)
    .map((r) => r.text)
    .join("");

/** The same content without any marks, for a plain text file. */
export function markdownToText(source: string): string {
  return parseMarkdown(source)
    .map((b) => {
      switch (b.type) {
        case "heading":
          return `\n${plainInline(b.text).toUpperCase()}\n`;
        case "paragraph":
          return `${plainInline(b.text)}\n`;
        case "item":
          return `${"  ".repeat(b.depth)}${b.marker === "•" ? "-" : b.marker} ${plainInline(b.text)}`;
        case "table":
          return `${[b.header, ...b.rows].map((r) => r.map(plainInline).join("  |  ")).join("\n")}\n`;
        case "rule":
          return "\n----------------------------------------\n";
      }
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
