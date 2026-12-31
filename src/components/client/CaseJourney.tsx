"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleDollarSign,
  ClipboardList,
  FileText,
  Gavel,
  Landmark,
  Mail,
  Minus,
  Plus,
  Signature,
  Users,
  type LucideIcon,
} from "lucide-react";
import { DeadlineCalendarTab } from "@/components/workspace/DeadlineCalendarTab";
import { Dialog } from "@/components/ui/Dialog";
import {
  buildTimeline,
  dueState,
  DUE_WORD,
  openTasks,
  undatedTasks,
  type TimelineItem,
  type TimelineTone,
} from "@/lib/client/case-story";
import { daysUntil, type CaseAudience } from "@/lib/client/case-overview";
import { URGENCY_RULE } from "@/lib/domain/urgency";
import { describeEventDate } from "@/lib/evidence/dates";
import { DrawnCheck, EmptyArt } from "@/components/ui/Brand";
import { EASE_OUT, prefersLessMotion } from "@/lib/client/motion";
import { sendCaseChange } from "@/lib/client/use-analysis-sync";
import { useRevealOnce } from "./useRevealOnce";
import type {
  FactCategory,
  MatterWorkspace,
  SourceQuoteAnchor,
  TimelineEntry,
  UserPreferences,
  UserRole,
} from "@/lib/domain/types";

const TONE_ICON: Record<TimelineTone, LucideIcon> = {
  event: CalendarDays,
  good: Check,
  bad: CircleAlert,
  task: ClipboardList,
  deadline: CalendarClock,
  court: Gavel,
};

const CATEGORY_ICON: Record<FactCategory, LucideIcon> = {
  signature: Signature,
  payment: Landmark,
  damages: CircleDollarSign,
  deadline: CalendarClock,
  notice: Mail,
  contract_term: FileText,
  event: CalendarDays,
  party: Users,
};

/** Ordinary events are told apart by colour as well as by icon. */
const CATEGORY_TONE: Partial<Record<FactCategory, string>> = {
  payment: "blue",
  party: "blue",
  contract_term: "gold",
};

function toneOf(item: TimelineItem): string {
  if (item.completed) return "good";
  if (item.tone !== "event") return item.tone;
  return (item.category && CATEGORY_TONE[item.category]) ?? "event";
}

/** Events the list shows before it is expanded. Matches .jr-events in shell.css. */
const LIST_ROWS = 3;

/** Every event is the same distance from the next, at five sizes. */
const SPACING = [130, 170, 215, 290, 385];
const EDGE = 130;

/* The wave: events sit high and low by turns. Matches the .jr- rules in shell.css. */
const HIGH_Y = 142;
const LOW_Y = 218;
const MID_Y = (HIGH_Y + LOW_Y) / 2;
const TRACK_HEIGHT = 362;

const NARROW = "(max-width: 767px)";
const REVEAL_START_MS = 250;
const REVEAL_LINE_MS = 1200;

/** "Today", "Tomorrow" or "In 5 days" for what is close. Nothing for the past or far ahead. */
function howSoon(item: TimelineItem): string | undefined {
  const days = item.completed ? null : daysUntil(item.date);
  if (days === null || days < 0 || days > 14) return undefined;
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${days} days`;
}

/** A confirmed date within the week. See URGENCY_RULE. */
const isClose = (item: TimelineItem) => !item.completed && item.standing === "urgent";

/** A wave through every event, entering and leaving at mid height. */
function wavePath(places: number[], width: number): string {
  const points = [
    [0, MID_Y],
    ...places.map((x, i) => [x, i % 2 === 0 ? HIGH_Y : LOW_Y]),
    [width, MID_Y],
  ];
  return points.reduce((d, [x, y], i) => {
    if (i === 0) return `M ${x} ${y}`;
    const [px, py] = points[i - 1];
    const cx = (px + x) / 2;
    return `${d} C ${cx} ${py}, ${cx} ${y}, ${x} ${y}`;
  }, "");
}

interface CaseJourneyProps {
  workspace: MatterWorkspace;
  userId: string;
  userRole: UserRole;
  audience: CaseAudience;
  /** An item to bring into view, until onFocused says it is. */
  focus?: { refId?: string; smooth?: boolean } | null;
  onFocused: () => void;
  /** Another person's view, shown without any way to change it. */
  readOnly?: boolean;
  preferences?: UserPreferences;
  onUpdatePreferences?: (patch: Partial<UserPreferences>) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
  /** Asks for a file, for the request with this key when there is one. */
  onUpload: (requestKey?: string) => void;
  onAskSteve: (refId: string) => void;
  onReview?: (refId: string) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
}

type EditorState =
  | { mode: "add" }
  | { mode: "correct"; item: TimelineItem }
  | { mode: "edit"; entry: TimelineEntry };

/** Everything with a date on the case, on one path and in one list. */
export function CaseJourney({
  workspace,
  userId,
  userRole,
  audience,
  focus,
  onFocused,
  readOnly = false,
  preferences,
  onUpdatePreferences,
  onInspectAnchor,
  onUpload,
  onAskSteve,
  onReview,
  onWorkspaceUpdated,
}: CaseJourneyProps) {
  const matterId = workspace.matter.id;
  const isClient = audience === "client";
  const items = useMemo(
    () => buildTimeline(workspace, { audience, userId }),
    [workspace, audience, userId]
  );
  const loose = useMemo(() => undatedTasks(workspace, audience), [workspace, audience]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [spacing, setSpacing] = useState(2);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState(0);
  const [atEnd, setAtEnd] = useState({ start: true, end: true });
  const [listOpen, setListOpen] = useState(false);
  /** The item someone was sent here for. It lights up on arrival, after the delay. */
  const [called, setCalled] = useState<{ key: string; delay?: number } | null>(null);
  /** The item just marked as done here. */
  const [finished, setFinished] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const reveal = useRevealOnce(scroller, matterId, items.length > 0 && room > 0);
  const detailRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const listHeight = useRef<number | null>(null);
  /** Where the arrows are heading, so quick clicks add up. */
  const heading = useRef({ left: 0, at: 0 });

  // Opens on the first event, until another one is picked.
  const selected = [...items, ...loose].find((i) => i.key === selectedKey) ?? items[0] ?? loose[0];

  const hasEvents = items.length > 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasEvents]);

  const { places, width } = useMemo(() => {
    const natural = EDGE * 2 + Math.max(0, items.length - 1) * SPACING[spacing];
    // A short timeline is spread over the whole width instead of ending early.
    const stretch = Math.max(1, room / natural);
    return {
      places: items.map((_, i) => (EDGE + i * SPACING[spacing]) * stretch),
      width: natural * stretch,
    };
  }, [items, spacing, room]);

  /** How many events are over. Today sits between the last of them and the next. */
  const over = useMemo(() => {
    const next = items.findIndex((i) => !i.past);
    return next < 0 ? items.length : next;
  }, [items]);
  const step = places.length > 1 ? places[1] - places[0] : EDGE * 1.3;
  const todayX =
    over === 0 ? places[0] - Math.min(step, EDGE * 1.4) / 2 : places[over - 1] + Math.min(step, EDGE * 1.4) / 2;
  const between = over > 0 && over < items.length;

  function checkEnds() {
    const el = scroller.current;
    if (!el) return;
    const start = el.scrollLeft <= 2;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    setAtEnd((was) => (was.start === start && was.end === end ? was : { start, end }));
  }
  useLayoutEffect(checkEnds, [width, room]);

  /** Scrolls the list, never the page, to the event that is picked. */
  function showInList(behavior: ScrollBehavior) {
    const el = listRef.current;
    const row = el?.querySelector<HTMLElement>('[aria-pressed="true"]')?.parentElement;
    if (!el || !row) return;
    const hidden =
      row.offsetTop < el.scrollTop ||
      row.offsetTop + row.offsetHeight > el.scrollTop + el.clientHeight;
    if (hidden) {
      el.scrollTo({ top: row.offsetTop - (el.clientHeight - row.offsetHeight) / 2, behavior });
    }
  }
  const listShown = useRef<string | null>(null);
  useEffect(() => {
    const opened = listShown.current !== matterId;
    listShown.current = matterId;
    showInList(opened ? "instant" : glide());
    // Only when another event is picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matterId, selected?.key]);

  // The list grows and shrinks from the height it had when the button was pressed.
  useLayoutEffect(() => {
    const el = listRef.current;
    const from = listHeight.current;
    listHeight.current = null;
    if (!el || from === null) return;
    if (from === el.offsetHeight || prefersLessMotion()) return showInList("instant");
    const change = el.animate(
      [
        { height: `${from}px`, maxHeight: "none", overflow: "hidden" },
        { height: `${el.offsetHeight}px`, maxHeight: "none", overflow: "hidden" },
      ],
      { duration: 280, easing: EASE_OUT }
    );
    change.onfinish = () => showInList("smooth");
  }, [listOpen]);

  /** When the line, drawn across what is on screen, arrives at this event. */
  function revealDelay(index: number): number | undefined {
    if (reveal?.phase !== "playing") return undefined;
    if (window.matchMedia(NARROW).matches) return REVEAL_START_MS + Math.min(index, 6) * 170;
    const reached = Math.min(1, Math.max(0, (places[index] - reveal.scrollLeft) / room));
    return Math.round(REVEAL_START_MS + reached * REVEAL_LINE_MS);
  }

  const glide = (): ScrollBehavior => (prefersLessMotion() ? "instant" : "smooth");

  /**
   * Scrolls the path, never the page. "center" puts the event in the middle;
   * "neighbors" moves only as far as it takes to show the ones on either side.
   */
  function bringIntoView(index: number, aim: "center" | "neighbors", behavior: ScrollBehavior) {
    const el = scroller.current;
    const stops = el?.querySelectorAll<HTMLElement>(".jr-stop");
    if (!el || !stops?.[index]) return;
    // On phones the path runs down instead of across.
    const down = window.matchMedia(NARROW).matches;
    const from = (i: number) => (down ? stops[i].offsetTop : stops[i].offsetLeft);
    const to = (i: number) => from(i) + (down ? stops[i].offsetHeight : stops[i].offsetWidth);
    const view = down ? el.clientHeight : el.clientWidth;
    const now = down ? el.scrollTop : el.scrollLeft;
    const first = index > 0 ? from(index - 1) : 0;
    const last = index < stops.length - 1 ? to(index + 1) : down ? el.scrollHeight : el.scrollWidth;

    let next = (from(index) + to(index) - view) / 2;
    if (aim === "neighbors" && last - first <= view) {
      if (first < now) next = first;
      else if (last > now + view) next = last - view;
      else return;
    }
    el.scrollTo({ [down ? "top" : "left"]: next, behavior });
  }

  function page(direction: 1 | -1) {
    const el = scroller.current;
    if (!el) return;
    const base = Date.now() - heading.current.at < 500 ? heading.current.left : el.scrollLeft;
    const most = el.scrollWidth - el.clientWidth;
    const left = Math.min(most, Math.max(0, base + direction * el.clientWidth * 0.75));
    heading.current = { left, at: Date.now() };
    el.scrollTo({ left, behavior: glide() });
  }

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = (places[items.indexOf(selected)] ?? 0) - el.clientWidth / 2;
    // Only when a case opens, its spacing changes, or a phone is turned sideways.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matterId, spacing, room > 0, room > 0 && window.matchMedia(NARROW).matches]);

  useEffect(() => {
    if (!focus) return;
    const wanted = [...items, ...loose].find((i) => i.sourceId === focus.refId);
    const behavior = focus.smooth ? glide() : "instant";
    if (wanted) {
      setSelectedKey(wanted.key);
      setCalled({ key: wanted.key });
      bringIntoView(items.indexOf(wanted), "center", "instant");
    }
    // Once its details have been drawn: show them with the path when both fit.
    requestAnimationFrame(() => {
      const path = scroller.current?.parentElement ?? sectionRef.current;
      const detail = detailRef.current;
      if (!path) return;
      const fits =
        !detail ||
        detail.getBoundingClientRect().bottom - path.getBoundingClientRect().top <
          window.innerHeight - 90;
      if (fits) path.scrollIntoView({ block: "start", behavior });
      else detail.scrollIntoView({ block: "center", behavior });
      detail?.focus({ preventScroll: true });
    });
    onFocused();
    // Runs for each new request only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  const waitingFor = called && called.delay === undefined ? called.key : null;
  useEffect(() => {
    const el = detailRef.current;
    if (!waitingFor || !el) return;
    const arrival = new IntersectionObserver(
      ([entry]) => {
        if (entry.intersectionRatio < 0.6) return;
        arrival.disconnect();
        // The first time, the wave is still drawing itself.
        const drawing = sectionRef.current?.dataset.reveal !== undefined;
        setCalled({ key: waitingFor, delay: drawing ? 1300 : 0 });
      },
      { threshold: 0.6 }
    );
    arrival.observe(el);
    return () => arrival.disconnect();
  }, [waitingFor]);
  const callOut = (key: string) =>
    called?.key === key && called.delay !== undefined
      ? {
          "data-called": "",
          style: { "--jr-call": `${called.delay}ms` } as React.CSSProperties,
        }
      : undefined;

  function select(item: TimelineItem) {
    setCalled(null);
    setFinished(null);
    setRemoving(null);
    setSelectedKey(item.key);
    setError(null);
  }

  async function change(url: string, method: "POST" | "PATCH" | "DELETE", body: unknown, failure: string) {
    setBusy(url);
    setError(null);
    const result = await sendCaseChange(url, method, body, failure);
    setBusy(null);
    if (result.error) setError(result.error);
    else if (result.workspace) onWorkspaceUpdated(result.workspace);
    return !result.error;
  }

  const base = `/api/matters/${matterId}`;
  async function setDone(item: TimelineItem, completed: boolean) {
    const saved = await change(
      item.key.startsWith("step-") ? `${base}/next-steps` : `${base}/deadlines/${item.sourceId}`,
      "PATCH",
      item.key.startsWith("step-") ? { stepId: item.sourceId, completed } : { completed },
      "That change wasn't saved. Please try again."
    );
    setFinished(saved && completed ? item.key : null);
  }
  const left = openTasks(workspace, { audience, userId }).length;

  const corrections = (workspace.timelineEntries ?? []).filter(
    (e) => e.kind === "correction" && e.status === "pending_review"
  );

  return (
    <section
      ref={sectionRef}
      id="case-timeline"
      className="jr"
      aria-labelledby="jr-title"
      data-reveal={reveal?.phase}
    >
      <header className="cw-head">
        <h2 id="jr-title">Timeline, tasks and deadlines</h2>
        <div className="jr-tools">
          {items.length > 2 && (
            <div className="jr-spacing" role="group" aria-label="Timeline spacing">
              <button
                type="button"
                className="cp-icon-btn"
                disabled={spacing === 0}
                onClick={() => setSpacing((s) => s - 1)}
                aria-label="Show more of the timeline"
                title="Show more of the timeline"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="cp-icon-btn"
                disabled={spacing === SPACING.length - 1}
                onClick={() => setSpacing((s) => s + 1)}
                aria-label="Spread the timeline out"
                title="Spread the timeline out"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          <button type="button" className="cp-link" onClick={() => setCalendarOpen(true)}>
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            Calendar
          </button>
          {!readOnly && (
            <button
              type="button"
              className="lot-btn lot-btn-ghost at-btn"
              onClick={() => setEditor({ mode: "add" })}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add to timeline
            </button>
          )}
        </div>
      </header>
      {!readOnly && (
        <p className="cw-hint">
          {isClient
            ? "Add an event, edit yours, or suggest a correction. Your legal team checks each one."
            : "Add, edit or remove events here, or ask Steve to. Every change keeps the earlier wording."}
        </p>
      )}

      {items.length === 0 ? (
        <div className="jr-empty">
          <EmptyArt name="timeline" />
          <p>
            {workspace.analysisJob?.running
              ? "Dates from your files will appear here as they are read."
              : "Your timeline starts with the first date. Upload a document, or add what happened and when."}
          </p>
        </div>
      ) : (
        <div className={`jr-track${atEnd.start && atEnd.end ? " fits" : ""}`}>
          <button
            type="button"
            className="jr-arrow"
            aria-disabled={atEnd.start}
            onClick={() => page(-1)}
            aria-label="Earlier events"
            title="Earlier events"
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <div
            ref={scroller}
            className="jr-scroll"
            tabIndex={0}
            role="region"
            aria-label="Timeline path"
            onScroll={checkEnds}
          >
            {room > 0 && (
              <svg
                viewBox={`0 0 ${width} ${TRACK_HEIGHT}`}
                aria-hidden="true"
                className="jr-wave"
                style={
                  {
                    width,
                    height: TRACK_HEIGHT,
                    ...(reveal?.phase === "playing" && {
                      "--jr-from": `${Math.max(0, width - reveal.scrollLeft)}px`,
                      "--jr-to": `${Math.max(0, width - reveal.scrollLeft - room)}px`,
                    }),
                  } as React.CSSProperties
                }
              >
                <defs>
                  <linearGradient id="jr-stroke" gradientUnits="userSpaceOnUse" x1="0" x2={width} y1="0" y2="0">
                    <stop offset="0" stopColor="var(--ja-blue)" stopOpacity="0" />
                    <stop offset={Math.min(0.12, EDGE / width)} stopColor="var(--ja-blue)" />
                    <stop offset={1 - Math.min(0.12, EDGE / width)} stopColor="var(--ja-cyan)" />
                    <stop offset="1" stopColor="var(--ja-cyan)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {/* Solid for what has happened, dotted for what is still to come. */}
                <clipPath id="jr-over">
                  <rect x="0" y="0" width={Math.max(0, todayX)} height={TRACK_HEIGHT} />
                </clipPath>
                <clipPath id="jr-ahead">
                  <rect x={todayX} y="0" width={Math.max(0, width - todayX)} height={TRACK_HEIGHT} />
                </clipPath>
                <g fill="none" stroke="url(#jr-stroke)" strokeWidth="2.5" strokeLinecap="round">
                  <path d={wavePath(places, width)} clipPath="url(#jr-over)" />
                  <path d={wavePath(places, width)} clipPath="url(#jr-ahead)" strokeDasharray="0.1 9" strokeWidth="3.5" />
                </g>
              </svg>
            )}
            {room > 0 && (
              <span
                className="jr-today"
                aria-hidden="true"
                style={{ left: todayX, top: between ? MID_Y : over === 0 ? HIGH_Y + 30 : MID_Y + (over % 2 ? -14 : 14) }}
              >
                Today
              </span>
            )}
            <ol className="jr-path" style={{ "--jr-width": `${width}px` } as React.CSSProperties}>
              {items.map((item, i) => {
                const Icon = item.completed
                  ? Check
                  : item.category
                    ? CATEGORY_ICON[item.category]
                    : TONE_ICON[item.tone];
                const delay = revealDelay(i);
                return (
                  <li
                    key={item.key}
                    className={`jr-stop ${i % 2 === 0 ? "high" : "low"} ${toneOf(item)}${
                      i >= over ? " ahead" : ""
                    }${i === over && over > 0 ? " next" : ""}${isClose(item) ? " close" : ""}`}
                    style={
                      {
                        "--jr-x": `${places[i]}px`,
                        "--jr-delay": delay === undefined ? undefined : `${delay}ms`,
                      } as React.CSSProperties
                    }
                  >
                    <button
                      type="button"
                      aria-pressed={selected?.key === item.key}
                      onClick={() => {
                        select(item);
                        bringIntoView(i, "neighbors", glide());
                      }}
                    >
                      <span className="jr-node" aria-hidden="true" {...callOut(item.key)}>
                        <Icon strokeWidth={1.75} />
                      </span>
                      <span className="jr-text">
                        <time dateTime={item.date}>{item.when}</time>
                        <span className="jr-title" title={item.title}>
                          {item.title}
                        </span>
                        <span className="jr-label">
                          {item.completed ? "Done" : item.label}
                          {howSoon(item) && <b>{howSoon(item)}</b>}
                          {item.anchor && (
                            <>
                              <FileText aria-hidden="true" />
                              <span className="sr-only">, from a document</span>
                            </>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          <button
            type="button"
            className="jr-arrow"
            aria-disabled={atEnd.end}
            onClick={() => page(1)}
            aria-label="Later events"
            title="Later events"
          >
            <ChevronRight aria-hidden="true" />
          </button>
        </div>
      )}

      <div className={`jr-below${items.length > 0 ? " split" : ""}`}>
        {items.length > 0 && (
          <div>
            <div className="jr-list-head">
              <h3 id="jr-list-title">
                Events <span>{items.length}</span>
              </h3>
              {items.length > LIST_ROWS && (
                <button
                  type="button"
                  className="cp-link"
                  aria-expanded={listOpen}
                  aria-controls="jr-events"
                  onClick={() => {
                    listHeight.current = listRef.current?.offsetHeight ?? null;
                    setListOpen(!listOpen);
                  }}
                >
                  {listOpen ? "Collapse" : "Expand"}
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <ol
              ref={listRef}
              id="jr-events"
              className={`jr-list jr-events${listOpen ? " open" : ""}`}
              aria-labelledby="jr-list-title"
            >
              {items.map((item, i) => (
                <li key={item.key}>
                  <button
                    type="button"
                    aria-pressed={selected?.key === item.key}
                    title={item.title}
                    onClick={() => {
                      select(item);
                      bringIntoView(i, "center", glide());
                      // Once its details have been drawn, and only if they are off screen.
                      requestAnimationFrame(() =>
                        detailRef.current?.scrollIntoView({ block: "nearest", behavior: glide() })
                      );
                    }}
                    className={toneOf(item)}
                    {...callOut(item.key)}
                  >
                    <strong>{item.when}</strong>
                    <span>{item.title}</span>
                    <small>{item.completed ? "Done" : item.label}</small>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}

        {selected && (
          <div ref={detailRef} tabIndex={-1} className="jr-detail" aria-live="polite" {...callOut(selected.key)}>
            <div key={selected.key}>
              <p className="jr-detail-date">
                {selected.date ? selected.when : "No date set"}
                {howSoon(selected) && (
                  <span className={`jr-soon${isClose(selected) ? " close" : ""}`}>{howSoon(selected)}</span>
                )}
                <span className={`jr-chip ${selected.completed ? "good" : selected.tone}`}>
                  {selected.completed ? "Done" : selected.label}
                </span>
                {dueState(selected) && selected.standing && (
                  <span className="jr-soon close" title={URGENCY_RULE}>{DUE_WORD[selected.standing]}</span>
                )}
              </p>
              <h3>{selected.title}</h3>
              {selected.description && selected.description !== selected.title && (
                <p>{selected.description}</p>
              )}
              {selected.source && <p className="jr-source">{selected.source}</p>}
              {selected.standing === "urgent" && <p className="jr-source">{URGENCY_RULE}</p>}
              {selected.progress && <p role="status" className="jr-source">{selected.progress}</p>}
              {selected.entry && <EntryHistory entry={selected.entry} />}
              {selected.entry?.responseNote && <p>Note: {selected.entry.responseNote}</p>}
              {finished === selected.key && selected.completed && (
                <p className="jr-finished">
                  <DrawnCheck />
                  <span>
                    <strong>{left === 0 && isClient ? "You\u2019re all caught up." : "Done."}</strong>{" "}
                    {left > 0 ? `${left} left to do on this case.` : "Nothing else is waiting on this case."}
                  </span>
                </p>
              )}
              {error && (
                <p role="alert" className="ad-inline-error">
                  {error}
                </p>
              )}
            </div>
            <div className="jr-detail-actions">
              {selected.anchor && (
                <button
                  type="button"
                  className="lot-btn lot-btn-primary at-btn"
                  onClick={() => onInspectAnchor(selected.anchor!)}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  Open {selected.anchor.documentName}, page {selected.anchor.pageNumber}
                </button>
              )}
              {!readOnly && !selected.completed && selected.action === "upload" && (
                <button
                  type="button"
                  className="lot-btn lot-btn-primary at-btn"
                  onClick={() => onUpload(selected.key)}
                >
                  Upload a file
                </button>
              )}
              {!readOnly && !selected.completed && selected.action === "steve" && (
                <button
                  type="button"
                  className="lot-btn lot-btn-primary at-btn"
                  onClick={() => onAskSteve(selected.sourceId)}
                >
                  Answer with Steve
                </button>
              )}
              {!readOnly && selected.action === "review" && selected.kind === "request" && onReview && (
                <button
                  type="button"
                  className="lot-btn lot-btn-primary at-btn"
                  onClick={() => onReview(selected.sourceId)}
                >
                  Open review
                </button>
              )}
              {!readOnly && selected.action === "review" && selected.kind === "deadline" && (
                <Decide
                  busy={busy !== null}
                  words={selected.label === "Date to confirm" ? ["Confirm this date", "Not a deadline"] : undefined}
                  onDecide={(yes) =>
                    change(
                      `${base}/deadlines/${selected.sourceId}`,
                      "PATCH",
                      yes && selected.label === "Date to confirm"
                        ? { confirm: true }
                        : { suggestionDecision: yes ? "approve" : "decline" },
                      "Your decision wasn't saved. Please try again."
                    )
                  }
                />
              )}
              {!readOnly &&
                !isClient &&
                selected.entry?.status === "pending_review" &&
                !selected.editable && (
                  <Decide
                    busy={busy !== null}
                    onDecide={(yes) =>
                      change(
                        `${base}/timeline/${selected.sourceId}`,
                        "PATCH",
                        { decision: yes ? "accepted" : "declined" },
                        "Your decision wasn't saved. Please try again."
                      )
                    }
                  />
                )}
              {!readOnly && selected.editable && selected.kind !== "added" && (
                <button
                  type="button"
                  disabled={busy !== null}
                  className="lot-btn lot-btn-ghost at-btn"
                  onClick={() => void setDone(selected, !selected.completed)}
                >
                  {selected.completed ? "Mark as not done" : "Mark as done"}
                </button>
              )}
              {!readOnly && selected.editable && selected.entry && (
                <>
                  <button
                    type="button"
                    className="lot-btn lot-btn-ghost at-btn"
                    onClick={() => setEditor({ mode: "edit", entry: selected.entry! })}
                  >
                    Edit
                  </button>
                  {(!isClient || selected.entry.status === "pending_review") &&
                    (removing === selected.key ? (
                      <span role="alertdialog" aria-label="Remove this event?" className="jr-decide">
                        <span>Remove this event?</span>
                        <button
                          type="button"
                          autoFocus
                          disabled={busy !== null}
                          className="lot-btn lot-btn-primary at-btn"
                          onClick={() => {
                            setRemoving(null);
                            void change(
                              `${base}/timeline/${selected.sourceId}`,
                              "DELETE",
                              undefined,
                              "It wasn't removed. Please try again."
                            );
                          }}
                        >
                          Remove
                        </button>
                        <button type="button" className="lot-btn lot-btn-ghost at-btn" onClick={() => setRemoving(null)}>
                          Keep it
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        className="cp-link"
                        onClick={() => setRemoving(selected.key)}
                      >
                        Remove
                      </button>
                    ))}
                </>
              )}
              {!readOnly && selected.kind === "event" && (
                <button
                  type="button"
                  className="cp-link"
                  onClick={() => setEditor({ mode: "correct", item: selected })}
                >
                  {isClient ? "Something wrong? Suggest a correction" : "Correct this event"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {corrections.length > 0 && (
        <div className="jr-corrections">
          <h3>{isClient ? "Corrections waiting for review" : "Corrections to review"}</h3>
          <ul>
            {corrections.map((c) => (
              <li key={c.id}>
                <p>
                  <strong>{c.title}</strong>
                  {c.eventDate && `, ${describeEventDate(c.eventDate, c.dateText)}`}
                  {c.description && <span>{c.description}</span>}
                  <small>
                    Changes &ldquo;
                    {workspace.facts.find((f) => f.id === c.targetFactId)?.title ?? "an earlier event"}
                    &rdquo;. From {c.createdByName ?? "someone on this case"}.
                  </small>
                </p>
                {!isClient && !readOnly && (
                  <Decide
                    busy={busy !== null}
                    onDecide={(yes) =>
                      change(
                        `${base}/timeline/${c.id}`,
                        "PATCH",
                        { decision: yes ? "accepted" : "declined" },
                        "Your decision wasn't saved. Please try again."
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {editor && (
        <TimelineEditor
          state={editor}
          isClient={isClient}
          base={base}
          onClose={() => setEditor(null)}
          onSaved={(ws) => {
            onWorkspaceUpdated(ws);
            setEditor(null);
          }}
        />
      )}
      {calendarOpen && (
        <Dialog title="Calendar" wide onClose={() => setCalendarOpen(false)}>
          <DeadlineCalendarTab
            workspace={workspace}
            userRole={userRole}
            accountPrefs={preferences}
            onAccountPrefsChange={onUpdatePreferences}
            onWorkspaceUpdated={onWorkspaceUpdated}
            onInspectAnchor={(anchor) => {
              setCalendarOpen(false);
              onInspectAnchor(anchor);
            }}
          />
        </Dialog>
      )}
    </section>
  );
}

/** Who wrote an event, and what it said before. */
function EntryHistory({ entry }: { entry: TimelineEntry }) {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium" });
  return (
    <>
      <p className="jr-source">
        Added by {entry.createdByName ?? "someone on this case"}, {day(entry.createdAt)}.
        {entry.version > 1 && ` Changed${entry.updatedByName ? ` by ${entry.updatedByName}` : ""}, ${day(entry.updatedAt)}.`}
      </p>
      {(entry.history?.length ?? 0) > 0 && (
        <details className="jr-history">
          <summary>{entry.history!.length === 1 ? "1 earlier wording" : `${entry.history!.length} earlier wordings`}</summary>
          <ul>
            {entry.history!.map((h, i) => (
              <li key={i}>
                {h.eventDate && `${describeEventDate(h.eventDate)}: `}
                {h.title}
                {h.description && `. ${h.description}`}
                <small>
                  Replaced {day(h.replacedAt)}
                  {h.replacedByName && ` by ${h.replacedByName}`}
                </small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function Decide({
  busy,
  words = ["Accept", "Decline"],
  onDecide,
}: {
  busy: boolean;
  words?: [string, string];
  onDecide: (yes: boolean) => void;
}) {
  return (
    <span className="jr-decide">
      <button
        type="button"
        disabled={busy}
        onClick={() => onDecide(true)}
        className="lot-btn lot-btn-primary at-btn"
      >
        {words[0]}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => onDecide(false)}
        className="lot-btn lot-btn-ghost at-btn"
      >
        {words[1]}
      </button>
    </span>
  );
}

function TimelineEditor({
  state,
  isClient,
  base,
  onClose,
  onSaved,
}: {
  state: EditorState;
  isClient: boolean;
  base: string;
  onClose: () => void;
  onSaved: (ws: MatterWorkspace) => void;
}) {
  const start =
    state.mode === "correct"
      ? {
          title: state.item.title,
          date: state.item.date && state.item.when,
          description: state.item.description,
        }
      : state.mode === "edit"
        ? {
            title: state.entry.title,
            date: state.entry.eventDate ? describeEventDate(state.entry.eventDate, state.entry.dateText) : "",
            description: state.entry.description,
          }
        : { title: "", date: "", description: "" };
  const [kind, setKind] = useState("event");
  /** What the entry says now, when someone else changed it meanwhile. */
  const [latest, setLatest] = useState(state.mode === "edit" ? state.entry : undefined);
  const changed = state.mode === "edit" && latest !== state.entry ? latest : undefined;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const event = { title: values.title, description: values.description, eventDate: values.date };
    setBusy(true);
    const failure = "It wasn't saved. Please try again.";
    const result =
      state.mode === "edit"
        ? await sendCaseChange(
            `${base}/timeline/${state.entry.id}`,
            "PATCH",
            { ...event, version: latest?.version },
            failure
          )
        : state.mode === "correct"
          ? await sendCaseChange(
              `${base}/timeline`,
              "POST",
              { ...event, targetFactId: state.item.sourceId },
              failure
            )
          : kind === "event"
            ? await sendCaseChange(`${base}/timeline`, "POST", event, failure)
            : await sendCaseChange(
                `${base}/deadlines`,
                "POST",
                {
                  title: values.title,
                  description: values.description,
                  dueDate: values.date,
                  entryType: kind,
                },
                failure
              );
    setBusy(false);
    if (result.workspace) return onSaved(result.workspace);
    if (result.entry) setLatest(result.entry);
    setError(result.error ?? failure);
  }

  const kinds = isClient
    ? [
        ["event", "Something that happened"],
        ["client_personal", "A reminder for me"],
        ["client_suggestion", "A date my legal team should check"],
      ]
    : [
        ["event", "Something that happened"],
        ["official", "A case deadline or court date"],
      ];
  const title =
    state.mode === "add" ? "Add to timeline" : state.mode === "edit" ? "Edit event" : "Correct this event";

  return (
    <Dialog
      title={title}
      subtitle={
        state.mode === "correct"
          ? isClient
            ? "Your legal team checks corrections. The original stays on record."
            : "The original stays on record."
          : undefined
      }
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={save} className="sh-form">
        {state.mode === "add" && (
          <label>
            What are you adding?
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="lot-input">
              {kinds.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Title
          <input name="title" required maxLength={160} defaultValue={start.title} className="lot-input" />
        </label>
        <label>
          Date
          {kind === "event" ? (
            <input
              key="words"
              name="date"
              required={state.mode !== "correct"}
              maxLength={60}
              defaultValue={start.date}
              placeholder="March 5, 2004"
              aria-describedby="jr-date-hint"
              className="lot-input"
            />
          ) : (
            <input key="day" name="date" type="date" required className="lot-input" />
          )}
          {kind === "event" && (
            <small id="jr-date-hint">Only know roughly? Enter 2004, March 2004 or early 2004.</small>
          )}
        </label>
        <label>
          What should we know about it? (optional)
          <textarea
            name="description"
            rows={4}
            maxLength={1000}
            defaultValue={start.description}
            className="lot-input"
          />
        </label>
        {error && (
          <p role="alert" className="ad-inline-error">
            {error}
          </p>
        )}
        {changed && (
          <blockquote className="jr-latest">
            <strong>{changed.title}</strong>
            {changed.eventDate && `, ${describeEventDate(changed.eventDate, changed.dateText)}`}
            {changed.description && <span>{changed.description}</span>}
          </blockquote>
        )}
        <div className="ad-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose} className="lot-btn lot-btn-ghost at-btn">
            Cancel
          </button>
          <button type="submit" disabled={busy} className="lot-btn lot-btn-primary at-btn">
            {busy ? "Saving…" : state.mode === "correct" ? "Send correction" : "Save"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
