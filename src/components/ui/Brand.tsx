import React from "react";

/*
 * The one decorative idea on the site: a balance. A thin gold beam under a
 * heading, the scales settling while something loads, and the same scales in a
 * seal when something is finished. Styles are the br- rules in styles/brand.css.
 */

/** A gold beam on its fulcrum, for the few headings that open a page. */
export function GoldRule({ className = "" }: { className?: string }) {
  return (
    <svg className={`br-rule ${className}`} viewBox="0 0 132 12" fill="none" aria-hidden="true">
      <path className="br-beam" d="M1 3h130" pathLength={1} />
      <path className="br-fulcrum" d="M66 4l5 7H61z" />
    </svg>
  );
}

/** The scales, finding their balance. Say what is loading in the text beside it. */
export function BalanceLoader({ size = 40 }: { size?: number }) {
  return (
    <svg className="br-balance" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M24 9v29" />
      <path className="gold" d="M16 40h16" />
      <g className="br-arm">
        <path d="M8 12h32" />
        <path className="pan" d="M8 12l-5 12a5.4 5.4 0 0 0 10 0z" />
        <path className="pan" d="M40 12l-5 12a5.4 5.4 0 0 0 10 0z" />
      </g>
    </svg>
  );
}

/** Draws itself once, when something has really been saved or finished. */
export function DrawnCheck({ size = 22 }: { size?: number }) {
  return (
    <svg className="br-check" width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" pathLength={1} />
      <path d="M7.3 12.4l3.2 3.2 6.2-6.7" pathLength={1} />
    </svg>
  );
}

/** For the end of something longer, like starting a case. */
export function Seal({ size = 108 }: { size?: number }) {
  return (
    <svg className="br-seal" width={size} height={size} viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <circle className="ring" cx="60" cy="60" r="55" pathLength={1} />
      <circle className="dots" cx="60" cy="60" r="48" />
      <g className="mark">
        <path d="M60 32v46M46 82h28M36 40h48" />
        <path d="M36 40l-9 21a9.6 9.6 0 0 0 18 0zM84 40l-9 21a9.6 9.6 0 0 0 18 0z" />
      </g>
    </svg>
  );
}

const ART = {
  /** A folder waiting for its first papers. */
  case: (
    <>
      <path d="M14 24a5 5 0 0 1 5-5h17l7 8h34a5 5 0 0 1 5 5v31a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5z" />
      <path d="M14 36h68" />
      <path className="gold" d="M40 52h16M48 46v12" />
    </>
  ),
  tasks: (
    <>
      <rect x="25" y="14" width="46" height="56" rx="5" />
      <path d="M39 14v-2a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v2" />
      <path d="M36 56h24" />
      <path className="gold" d="M38 36l7 7 14-15" />
    </>
  ),
  documents: (
    <>
      <path d="M36 12h24l12 12v36a4 4 0 0 1-4 4H36a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4z" />
      <path d="M60 12v12h12M42 36h20M42 46h20" />
      <path d="M24 22v46a4 4 0 0 0 4 4h32" />
      <path className="gold" d="M42 55h10" />
    </>
  ),
  messages: (
    <>
      <path d="M18 18h46a5 5 0 0 1 5 5v22a5 5 0 0 1-5 5H38L26 60V50h-8a5 5 0 0 1-5-5V23a5 5 0 0 1 5-5z" />
      <path d="M77 32a5 5 0 0 1 5 5v20a5 5 0 0 1-5 5h-3v9l-10-9H48" />
      <path className="gold" d="M27 30h28M27 39h17" />
    </>
  ),
  search: (
    <>
      <circle cx="42" cy="36" r="22" />
      <path d="M58 52l17 17" />
      <path className="gold" d="M32 36h20" />
    </>
  ),
  timeline: (
    <>
      <path d="M10 48c12 0 12-20 24-20s12 20 24 20" />
      <path d="M62 47c8-3 10-19 24-19" strokeDasharray="1 6" />
      <circle cx="34" cy="28" r="6" />
      <circle className="gold" cx="58" cy="48" r="6" />
    </>
  ),
} as const;

export type EmptyArtName = keyof typeof ART;

/** Line drawings for places with nothing in them yet, all in one hand. */
export function EmptyArt({ name }: { name: EmptyArtName }) {
  return (
    <svg className="br-art" width={96} height={80} viewBox="0 0 96 80" fill="none" aria-hidden="true">
      {ART[name]}
    </svg>
  );
}
