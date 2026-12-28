"use client";

import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AlarmClock,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileText,
  Landmark,
  Mail,
  Signature,
  Users,
  type LucideIcon,
} from "lucide-react";
import type {
  ExtractedFact,
  FactCategory,
  SourceQuoteAnchor,
} from "@/lib/domain/types";
import { formatDay, formatUsd } from "@/lib/client/case-overview";

interface CaseTimelineProps {
  matterId: string;
  /** Dated events, already in display order. */
  events: ExtractedFact[];
  analysisRunning: boolean;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  onOpenFullTimeline: () => void;
}

const CATEGORY: Record<
  FactCategory,
  { icon: LucideIcon; label: string; tone: string }
> = {
  signature: { icon: Signature, label: "Signature", tone: "good" },
  payment: { icon: Landmark, label: "Payment", tone: "blue" },
  damages: { icon: CircleDollarSign, label: "Money owed", tone: "warn" },
  deadline: { icon: AlarmClock, label: "Deadline", tone: "warn" },
  notice: { icon: Mail, label: "Notice", tone: "cyan" },
  contract_term: { icon: FileText, label: "Agreement", tone: "gold" },
  event: { icon: CalendarDays, label: "Event", tone: "cyan" },
  party: { icon: Users, label: "People", tone: "blue" },
};

const SOURCE_LABEL: Partial<Record<ExtractedFact["verificationStatus"], string>> = {
  attorney_approved: "Confirmed by your legal team",
  verified_quote: "Quoted from your documents",
  uncertain_scan_quote: "From a hard-to-read scan, please double-check",
  client_claim_unverified: "From what you told us",
  needs_client_clarification: "Your legal team has a question about this",
};

const MIN_SLOT = 184;
const TRACK_HEIGHT = 284;
const HIGH_Y = 104;
const LOW_Y = 180;
const MOBILE_LIMIT = 5;

const NARROW = "(max-width: 767px)";
function subscribeNarrow(onChange: () => void) {
  const mq = window.matchMedia(NARROW);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** Cases whose timeline has already played its entrance since the page loaded. */
const revealedCases = new Set<string>();
const REVEAL_START_MS = 250;
const REVEAL_LINE_MS = 1000;
const REVEAL_TOTAL_MS = 2200;

type Reveal = "waiting" | "playing" | null;

/**
 * Plays the entrance once per case, when the timeline is first scrolled into
 * view. Without IntersectionObserver, or when the person prefers less motion,
 * this stays null and the timeline is simply shown.
 */
function useRevealOnce(
  ref: React.RefObject<HTMLElement | null>,
  id: string,
  ready: boolean
): Reveal {
  const [reveal, setReveal] = useState<Reveal>(null);

  // Before paint, so the finished timeline never flashes first.
  useLayoutEffect(() => {
    const el = ref.current;
    if (
      !el ||
      !ready ||
      revealedCases.has(id) ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      el.closest(".lot-reduced-motion")
    ) {
      return;
    }
    setReveal("waiting");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const viewport = entry.rootBounds?.height ?? window.innerHeight;
        const enough =
          entry.intersectionRatio >= 0.35 ||
          entry.intersectionRect.height >= viewport * 0.4;
        if (!entry.isIntersecting || !enough) return;
        observer.disconnect();
        revealedCases.add(id);
        setReveal("playing");
        timer = setTimeout(() => setReveal(null), REVEAL_TOTAL_MS);
      },
      { threshold: [0, 0.1, 0.2, 0.3, 0.35, 0.5, 0.75, 1] }
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
      setReveal(null);
    };
  }, [ref, id, ready]);

  return reveal;
}

/** A wave through the milestone centres, entering and leaving at mid height. */
function wavePath(count: number, slot: number): string {
  const mid = (HIGH_Y + LOW_Y) / 2;
  const points: Array<[number, number]> = [
    [0, mid],
    ...Array.from({ length: count }, (_, i): [number, number] => [
      slot * (i + 0.5),
      i % 2 === 0 ? HIGH_Y : LOW_Y,
    ]),
    [slot * count, mid],
  ];
  return points.reduce((d, [x, y], i) => {
    if (i === 0) return `M ${x} ${y}`;
    const [px, py] = points[i - 1];
    const cx = (px + x) / 2;
    return `${d} C ${cx} ${py}, ${cx} ${y}, ${x} ${y}`;
  }, "");
}

export function CaseTimeline({
  matterId,
  events,
  analysisRunning,
  onInspectAnchor,
  onOpenFullTimeline,
}: CaseTimelineProps) {
  const narrow = useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false
  );
  // Watched instead of the card, whose own clipping would count as out of view.
  const frameRef = useRef<HTMLDivElement>(null);
  const reveal = useRevealOnce(frameRef, matterId, events.length > 0);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const selectedIndex = Math.max(
    0,
    events.findIndex((e) => e.id === selectedId)
  );
  const selected = events[selectedIndex];
  const slot = Math.max(MIN_SLOT, width / Math.max(events.length, 1));
  const overflows = !narrow && width > 0 && slot * events.length > width + 1;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || narrow) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [narrow, events.length === 0]);

  /** When the line, spreading out from the middle, arrives at this milestone. */
  function revealDelay(index: number): number {
    if (narrow) return REVEAL_START_MS + index * 170;
    const centre = width / 2;
    const x = slot * (index + 0.5);
    const reach = x < centre ? centre : slot * events.length - centre;
    return REVEAL_START_MS + (Math.abs(x - centre) / reach) * REVEAL_LINE_MS;
  }

  function select(index: number) {
    const event = events[index];
    if (!event) return;
    setSelectedId(event.id);
    scrollerRef.current?.scrollTo({
      left: slot * (index + 0.5) - width / 2,
      behavior: "smooth",
    });
  }

  function renderDetail(event: ExtractedFact) {
    const meta = CATEGORY[event.category] ?? CATEGORY.event;
    const amount = formatUsd(event.amountCents);
    const source = SOURCE_LABEL[event.verificationStatus];
    return (
      <div className="cp-tl-detail" aria-live="polite">
        {!narrow && (
          <span className={`cp-tl-node ${meta.tone}`} aria-hidden="true">
            <meta.icon className="h-5 w-5" strokeWidth={1.75} />
          </span>
        )}
        <div>
          {!narrow && <h3>{event.title}</h3>}
          <p className="cp-tl-facts">
            {meta.label}
            {!narrow && <> · {formatDay(event.eventDate!, { alwaysYear: true })}</>}
            {amount && <> · {amount}</>}
          </p>
          <p>{event.summary}</p>
          {source && <p className="cp-tl-source">{source}</p>}
          {event.anchor && (
            <button
              type="button"
              onClick={() => onInspectAnchor(event.anchor!)}
              className="cp-link"
            >
              View {event.anchor.documentName}, page {event.anchor.pageNumber}
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  function renderNode(event: ExtractedFact, index: number) {
    const meta = CATEGORY[event.category] ?? CATEGORY.event;
    const active = index === selectedIndex;
    return (
      <li
        key={event.id}
        className={`cp-tl-item ${index % 2 === 0 ? "high" : "low"}`}
        style={
          {
            width: narrow ? undefined : slot,
            "--cp-delay": reveal ? `${Math.round(revealDelay(index))}ms` : undefined,
          } as React.CSSProperties
        }
      >
        <button
          type="button"
          aria-pressed={active}
          onClick={() => select(index)}
          className={`cp-tl-btn${active ? " active" : ""}`}
        >
          <span className={`cp-tl-node ${meta.tone}`}>
            <meta.icon className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span className="cp-tl-label">
            <strong title={event.title}>{event.title}</strong>
            <span>{formatDay(event.eventDate!, { alwaysYear: true })}</span>
          </span>
        </button>
        {narrow && active && renderDetail(event)}
      </li>
    );
  }

  const shown = narrow && !showAll ? events.slice(0, MOBILE_LIMIT) : events;

  return (
    <div ref={frameRef}>
      <section
        aria-labelledby="cp-timeline-title"
        data-reveal={reveal ?? undefined}
        className="cp-timeline"
      >
        <div className="cp-timeline-head">
          <h2 id="cp-timeline-title">
            <CalendarDays className="h-6 w-6" aria-hidden="true" />
            Case Timeline
          </h2>
          <div>
            {overflows && (
              <>
                <button
                  type="button"
                  disabled={selectedIndex === 0}
                  onClick={() => select(selectedIndex - 1)}
                  aria-label="Previous event"
                  className="cp-icon-btn"
                >
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                </button>
                <span className="cp-tl-count">
                  {selectedIndex + 1} / {events.length}
                </span>
                <button
                  type="button"
                  disabled={selectedIndex === events.length - 1}
                  onClick={() => select(selectedIndex + 1)}
                  aria-label="Next event"
                  className="cp-icon-btn"
                >
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </>
            )}
            <button type="button" onClick={onOpenFullTimeline} className="cp-link">
              Full timeline
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {events.length === 0 ? (
          <p className="cp-quiet">
            {analysisRunning
              ? "We're reading your documents. Dated events will appear here as we find them."
              : "No dated events yet. Upload contracts, emails or invoices and the key dates will appear here."}
          </p>
        ) : (
          <>
            <div
              ref={scrollerRef}
              className={narrow ? "cp-tl-vertical" : "cp-tl-scroller"}
            >
              {!narrow && width > 0 && (
                <svg
                  width={slot * events.length}
                  height={TRACK_HEIGHT}
                  aria-hidden="true"
                  className="cp-tl-wave"
                  style={
                    {
                      "--cp-left": `${width / 2}px`,
                      "--cp-right": `${slot * events.length - width / 2}px`,
                    } as React.CSSProperties
                  }
                >
                  <defs>
                    <linearGradient
                      id="cp-tl-stroke"
                      gradientUnits="userSpaceOnUse"
                      x1="0"
                      x2={slot * events.length}
                      y1="0"
                      y2="0"
                    >
                      <stop offset="0" stopColor="var(--ja-blue)" stopOpacity="0" />
                      <stop offset="0.12" stopColor="var(--ja-blue)" />
                      <stop offset="0.88" stopColor="var(--ja-cyan)" />
                      <stop offset="1" stopColor="var(--ja-cyan)" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  <path
                    d={wavePath(events.length, slot)}
                    fill="none"
                    stroke="url(#cp-tl-stroke)"
                    strokeWidth="2.5"
                  />
                </svg>
              )}
              <ol>{shown.map(renderNode)}</ol>
            </div>
            {narrow && events.length > MOBILE_LIMIT && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="cp-link"
              >
                {showAll ? "Show fewer events" : `Show all ${events.length} events`}
              </button>
            )}
            {!narrow && selected && renderDetail(selected)}
          </>
        )}
      </section>
    </div>
  );
}
