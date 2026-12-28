import React from "react";
import { parseInline, parseMarkdown, type MarkdownBlock } from "@/lib/text/markdown";

/** The one kind of link shown: a court opinion on CourtListener. Any other stays plain text. */
const OPINION_LINK = /\[([^\]\n]+)\]\((https:\/\/www\.courtlistener\.com\/opinion\/[\w/-]+)\)/;

function Inline({ text }: { text: string }) {
  // Splitting on the pattern gives: text, link name, address, text, and so on.
  return text.split(OPINION_LINK).map((part, i, all) => {
    if (i % 3 === 2) return null;
    if (i % 3 === 1) {
      return (
        <a key={i} href={all[i + 1]} target="_blank" rel="noreferrer">
          {part}
        </a>
      );
    }
    return parseInline(part).map((run, j) =>
      run.bold ? (
        <strong key={`${i}-${j}`}>{run.text}</strong>
      ) : run.italic ? (
        <em key={`${i}-${j}`}>{run.text}</em>
      ) : (
        run.text
      )
    );
  });
}

function Block({ block }: { block: MarkdownBlock }) {
  switch (block.type) {
    case "heading":
      return (
        <p className="md-heading" role="heading" aria-level={Math.min(6, block.level + 2)}>
          <Inline text={block.text} />
        </p>
      );
    case "paragraph":
      return (
        <p>
          <Inline text={block.text} />
        </p>
      );
    case "item":
      return (
        <p className="md-item" style={{ marginLeft: block.depth * 18 }}>
          <span>{block.marker}</span>
          <span>
            <Inline text={block.text} />
          </span>
        </p>
      );
    case "table":
      return (
        <div className="md-table" tabIndex={0} role="region" aria-label="Table">
          <table>
            <thead>
              <tr>
                {block.header.map((h, i) => (
                  <th key={i} scope="col">
                    <Inline text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>
                      <Inline text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "rule":
      return <hr />;
  }
}

/** Shows what Steve writes as text, never as page code. */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      {parseMarkdown(text).map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
