import React from "react";

export type SteveMood = "idle" | "thinking" | "happy" | "alert";

const MOUTH: Record<SteveMood, string> = {
  idle: "M553 557Q650 625 736 527",
  thinking: "M590 578Q645 588 700 560",
  happy: "M540 548Q655 668 750 516",
  alert: "M590 580Q645 555 700 562",
};

/**
 * The one drawing of Steve used everywhere. His face is drawn over the picture
 * so he can blink and react without any video.
 */
export function SteveAvatar({
  size = 64,
  mood = "idle",
  siren = false,
}: {
  size?: number;
  mood?: SteveMood;
  /** A red light on his head, for something important. */
  siren?: boolean;
}) {
  return (
    <span className={`st-avatar ${mood}`} style={{ width: size, height: size }} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/steve/steve-base.webp" alt="" width={size} height={size} draggable={false} />
      <svg viewBox="0 0 1254 1254">
        <g className="st-eyes" fill="#19DCFF">
          <rect x="407" y="334" width="99" height="202" rx="49" transform="rotate(-8 456 435)" />
          <rect x="730" y="276" width="99" height="202" rx="49" transform="rotate(-8 779 377)" />
        </g>
        <path d={MOUTH[mood]} fill="none" stroke="#19DCFF" strokeWidth="22" strokeLinecap="round" />
        {siren && (
          <g className="st-siren" transform="translate(560 26) rotate(-8)">
            <rect x="-86" y="96" width="172" height="40" rx="14" fill="#26324a" />
            <path d="M-62 96V44a62 62 0 0 1 124 0v52z" fill="#FF3B3B" />
            <path d="M-30 80V46a30 30 0 0 1 30-30" fill="none" stroke="#FFC9C9" strokeWidth="14" strokeLinecap="round" />
          </g>
        )}
      </svg>
    </span>
  );
}
