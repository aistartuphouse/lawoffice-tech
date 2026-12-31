"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  FileSearch,
  ListFilter,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { DrawnCheck } from "@/components/ui/Brand";
import { buildCalendarIcs, sanitizeIcsFilename } from "@/lib/export/ics";
import { formatDay } from "@/lib/client/case-overview";
import { deadlineStanding } from "@/lib/domain/urgency";
import { isFullDate } from "@/lib/evidence/dates";
import { CALENDAR_STORAGE_KEY, optionalCookiesAllowed } from "@/lib/cookie-choice";
import type {
  CalendarDateScope,
  CalendarDensityMode,
  CalendarViewMode,
  MatterDeadline,
  MatterWorkspace,
  SourceQuoteAnchor,
  UserPreferences,
  UserRole,
} from "@/lib/domain/types";
import { resolveClientNextSteps } from "@/lib/pipeline/client-steps";

interface DeadlineCalendarTabProps {
  workspace: MatterWorkspace;
  userRole?: UserRole;
  initialFocusDate?: string;
  accountPrefs?: UserPreferences;
  onAccountPrefsChange?: (patch: Partial<UserPreferences>) => void;
  onWorkspaceUpdated: (ws: MatterWorkspace) => void;
  onInspectAnchor: (anchor: SourceQuoteAnchor) => void;
}

type DateScope = CalendarDateScope;
type CalendarDensity = CalendarDensityMode;

interface CalendarPrefs {
  view: CalendarViewMode;
  weekStartsOn: 0 | 1; // 0 = Sun, 1 = Mon
  density: CalendarDensity;
  scope: DateScope;
  showCompleted: boolean;
  highlightWeekends: boolean;
}

interface CalendarEventItem {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  subtitle?: string;
  kind: "deadline" | "notice" | "payment" | "event" | "step";
  priority: "critical" | "high" | "normal";
  completed: boolean;
  deadlineRecord?: MatterDeadline;
  anchor?: SourceQuoteAnchor;
}

const DEFAULT_PREFS: CalendarPrefs = {
  view: "month",
  weekStartsOn: 0,
  density: "detailed",
  scope: "all",
  showCompleted: true,
  highlightWeekends: true,
};

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function toIsoDate(year: number, monthZero: number, day: number): string {
  const m = String(monthZero + 1).padStart(2, "0");
  const d = String(day).padStart(2, "0");
  return `${year}-${m}-${d}`;
}

function todayIso(): string {
  const now = new Date();
  return toIsoDate(now.getFullYear(), now.getMonth(), now.getDate());
}

function parseIsoParts(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) };
}

function itemPillClass(item: CalendarEventItem): string {
  if (item.completed) {
    return "border-[var(--ja-good)]/30 bg-[var(--ja-good)]/10 text-[var(--ja-good)] line-through opacity-75";
  }
  if (item.kind === "deadline") {
    if (item.priority === "critical") {
      return "border-[var(--ja-bad)]/55 bg-[var(--ja-bad)]/25 text-[var(--ja-bad)]";
    }
    return "border-[var(--ja-warn)]/50 bg-[var(--ja-warn)]/20 text-[var(--ja-warn)]";
  }
  if (item.kind === "notice") return "border-[var(--ja-gold)]/45 bg-[var(--ja-gold)]/15 text-[var(--ja-gold)]";
  if (item.kind === "payment") return "border-[var(--ja-good)]/45 bg-[var(--ja-good)]/20 text-[var(--ja-good)]";
  if (item.kind === "step") return "border-[var(--ja-cyan)]/45 bg-[var(--ja-blue)]/20 text-[var(--ja-cyan)]";
  return "border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] text-[var(--ja-ink)]";
}

function dotColorClass(item: CalendarEventItem): string {
  if (item.completed) return "bg-[var(--ja-good)]";
  if (item.kind === "deadline" && item.priority === "critical") return "bg-[var(--ja-bad)]";
  if (item.kind === "deadline") return "bg-[var(--ja-warn)]";
  if (item.kind === "notice") return "bg-[var(--ja-gold)]";
  if (item.kind === "payment") return "bg-[var(--ja-good)]";
  return "bg-[var(--ja-cyan)]";
}

function prefsFromAccount(accountPrefs?: UserPreferences): Partial<CalendarPrefs> {
  if (!accountPrefs) return {};
  const out: Partial<CalendarPrefs> = {};
  if (accountPrefs.calendarView !== undefined) out.view = accountPrefs.calendarView;
  if (accountPrefs.calendarWeekStartsOn !== undefined) {
    out.weekStartsOn = accountPrefs.calendarWeekStartsOn;
  }
  if (accountPrefs.calendarDensity !== undefined) {
    out.density = accountPrefs.calendarDensity;
  }
  if (accountPrefs.calendarScope !== undefined) out.scope = accountPrefs.calendarScope;
  if (accountPrefs.calendarShowCompleted !== undefined) {
    out.showCompleted = accountPrefs.calendarShowCompleted;
  }
  if (accountPrefs.calendarShowWeekends !== undefined) {
    out.highlightWeekends = accountPrefs.calendarShowWeekends;
  }
  return out;
}

function accountPatchFromCalendar(patch: Partial<CalendarPrefs>): Partial<UserPreferences> {
  const out: Partial<UserPreferences> = {};
  if (patch.view !== undefined) out.calendarView = patch.view;
  if (patch.weekStartsOn !== undefined) out.calendarWeekStartsOn = patch.weekStartsOn;
  if (patch.density !== undefined) out.calendarDensity = patch.density;
  if (patch.scope !== undefined) out.calendarScope = patch.scope;
  if (patch.showCompleted !== undefined) out.calendarShowCompleted = patch.showCompleted;
  if (patch.highlightWeekends !== undefined) {
    out.calendarShowWeekends = patch.highlightWeekends;
  }
  return out;
}

export function DeadlineCalendarTab({
  workspace,
  userRole = "attorney",
  initialFocusDate,
  accountPrefs,
  onAccountPrefsChange,
  onWorkspaceUpdated,
  onInspectAnchor,
}: DeadlineCalendarTabProps) {
  const isClient = userRole === "client";
  const [prefs, setPrefs] = useState<CalendarPrefs>(() => ({
    ...DEFAULT_PREFS,
    ...prefsFromAccount(accountPrefs),
  }));
  const [prefsOpen, setPrefsOpen] = useState(false);

  // Hydrate from localStorage fallback on mount when account prefs are unset
  useEffect(() => {
    try {
      const raw = localStorage.getItem(CALENDAR_STORAGE_KEY);
      const localParsed = raw ? (JSON.parse(raw) as Partial<CalendarPrefs>) : {};
      setPrefs((prev) => ({
        ...prev,
        ...localParsed,
        ...prefsFromAccount(accountPrefs),
      }));
    } catch {
      // ignore storage errors
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync if calendar defaults are changed in Account Settings modal
  useEffect(() => {
    const fromAcct = prefsFromAccount(accountPrefs);
    if (Object.keys(fromAcct).length === 0) return;
    setPrefs((prev) => ({ ...prev, ...fromAcct }));
  }, [
    accountPrefs?.calendarView,
    accountPrefs?.calendarWeekStartsOn,
    accountPrefs?.calendarDensity,
    accountPrefs?.calendarScope,
    accountPrefs?.calendarShowCompleted,
    accountPrefs?.calendarShowWeekends,
  ]);

  function updatePrefs(patch: Partial<CalendarPrefs>) {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      try {
        if (optionalCookiesAllowed(document.cookie)) {
          localStorage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(next));
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
    const acctPatch = accountPatchFromCalendar(patch);
    if (Object.keys(acctPatch).length > 0) {
      onAccountPrefsChange?.(acctPatch);
    }
  }

  const allItems = useMemo<CalendarEventItem[]>(() => {
    const items: CalendarEventItem[] = [];
    const factById = new Map(workspace.facts.map((f) => [f.id, f]));

    for (const d of workspace.deadlines || []) {
      if (d.entryType === "client_suggestion" && d.suggestionStatus === "declined") {
        continue;
      }
      const linkedFact = d.relatedFactId ? factById.get(d.relatedFactId) : undefined;
      items.push({
        id: `dl-${d.id}`,
        date: d.dueDate.slice(0, 10),
        title: d.title,
        subtitle: [d.description, d.entryType === "client_personal" ? "" : d.basis?.source].filter(Boolean).join(" "),
        kind: "deadline",
        // Red is kept for a confirmed date that is close or past.
        priority: deadlineStanding(d) ? "critical" : "normal",
        completed: d.completed,
        deadlineRecord: d,
        anchor: linkedFact?.anchor,
      });
    }

    for (const f of workspace.facts) {
      if (!f.eventDate || !/^\d{4}-\d{2}-\d{2}/.test(f.eventDate)) continue;
      if (f.verificationStatus === "attorney_rejected") continue;
      // Skip duplicating facts that are already represented as AI deadlines
      if (
        (workspace.deadlines || []).some((d) => d.relatedFactId === f.id) &&
        f.category === "deadline"
      ) {
        continue;
      }
      const dateStr = f.eventDate.slice(0, 10);
      const kind: CalendarEventItem["kind"] =
        f.category === "deadline"
          ? "deadline"
          : f.category === "notice"
          ? "notice"
          : f.category === "payment" || f.category === "damages"
          ? "payment"
          : "event";
      items.push({
        id: `fact-${f.id}`,
        date: dateStr,
        title: f.title,
        subtitle: f.summary,
        kind,
        priority: f.category === "deadline" ? "high" : "normal",
        completed: false,
        anchor: f.anchor,
      });
    }

    for (const s of resolveClientNextSteps(workspace)) {
      if (!s.dueDate || !/^\d{4}-\d{2}-\d{2}/.test(s.dueDate)) continue;
      const dateStr = s.dueDate.slice(0, 10);
      if (
        (workspace.deadlines || []).some(
          (d) => d.dueDate === dateStr && d.title === s.title
        )
      ) {
        continue;
      }
      items.push({
        id: `step-${s.id}`,
        date: dateStr,
        title: `Next Step: ${s.title}`,
        subtitle: s.whyItMatters,
        kind: "step",
        priority: s.priority === "immediate" ? "high" : "normal",
        completed: Boolean(s.completed),
      });
    }

    for (const w of workspace.workItems ?? []) {
      if (!w.dueDate) continue;
      items.push({
        id: `work-${w.id}`,
        date: w.dueDate.slice(0, 10),
        title: w.title,
        subtitle: w.detail,
        kind: "step",
        priority: "high",
        completed: w.status === "completed",
      });
    }

    for (const e of workspace.timelineEntries ?? []) {
      if (e.kind !== "event" || e.status === "declined" || !isFullDate(e.eventDate)) continue;
      items.push({
        id: `entry-${e.id}`,
        date: e.eventDate.slice(0, 10),
        title: e.title,
        subtitle: e.description,
        kind: "event",
        priority: "normal",
        completed: false,
      });
    }

    return items.sort((a, b) => a.date.localeCompare(b.date));
  }, [workspace]);

  const visibleItems = useMemo(() => {
    return allItems.filter((item) => {
      if (prefs.scope === "deadlines_only" && item.kind !== "deadline") return false;
      if (!prefs.showCompleted && item.completed) return false;
      return true;
    });
  }, [allItems, prefs.scope, prefs.showCompleted]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const item of visibleItems) {
      const list = map.get(item.date) || [];
      list.push(item);
      map.set(item.date, list);
    }
    return map;
  }, [visibleItems]);

  const initialAnchorDate = useMemo(() => {
    if (initialFocusDate && parseIsoParts(initialFocusDate)) return initialFocusDate;
    function handleExportIcs() {
    if (visibleItems.length === 0) return;
    const icsContent = buildCalendarIcs({
      calendarName: `${workspace.matter.title}, Case Calendar`,
      matterId: workspace.matter.id,
      events: visibleItems.map((item) => ({
        id: item.id,
        date: item.date,
        title: item.title,
        description: item.subtitle,
        kind: item.kind,
        priority: item.priority,
        completed: item.completed,
        tentative: Boolean(item.deadlineRecord && !item.deadlineRecord.basis?.confirmed),
      })),
    });

    const blob = new Blob([icsContent], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = sanitizeIcsFilename(workspace.matter.title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setExportedCount(visibleItems.length);
    window.setTimeout(() => setExportedCount(null), 3500);
  }

  const today = todayIso();
    const nextOpenDeadline = visibleItems.find(
      (i) => i.kind === "deadline" && !i.completed && i.date >= today
    );
    return nextOpenDeadline?.date || visibleItems[0]?.date || today;
  }, [initialFocusDate, visibleItems]);

  const [cursorDate, setCursorDate] = useState<string>(initialAnchorDate);
  const [selectedDate, setSelectedDate] = useState<string>(initialAnchorDate);
  const [selectedAgendaItemId, setSelectedAgendaItemId] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [addingForSelected, setAddingForSelected] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [exportedCount, setExportedCount] = useState<number | null>(null);

  useEffect(() => {
    if (initialFocusDate && parseIsoParts(initialFocusDate)) {
      setCursorDate(initialFocusDate);
      setSelectedDate(initialFocusDate);
    }
  }, [initialFocusDate]);

  const cursorParts = parseIsoParts(cursorDate) || {
    year: new Date().getFullYear(),
    month: new Date().getMonth(),
    day: 1,
  };

  const weekdayHeaders = useMemo(() => {
    const base = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return prefs.weekStartsOn === 1 ? [...base.slice(1), base[0]] : base;
  }, [prefs.weekStartsOn]);

  const monthCells = useMemo(() => {
    const { year, month } = cursorParts;
    const firstDow = new Date(year, month, 1).getDay();
    const offset = (firstDow - prefs.weekStartsOn + 7) % 7;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;

    const cells: Array<{ iso: string; day: number; inMonth: boolean; dow: number }> = [];
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(year, month, 1 - offset + i);
      cells.push({
        iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
        day: d.getDate(),
        inMonth: d.getMonth() === month,
        dow: d.getDay(),
      });
    }
    return cells;
  }, [cursorParts, prefs.weekStartsOn]);

  const weekCells = useMemo(() => {
    const p = parseIsoParts(selectedDate) || cursorParts;
    const base = new Date(p.year, p.month, p.day);
    const dow = base.getDay();
    const offset = (dow - prefs.weekStartsOn + 7) % 7;
    const cells: Array<{ iso: string; day: number; label: string; dow: number }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offset + i);
      cells.push({
        iso: toIsoDate(d.getFullYear(), d.getMonth(), d.getDate()),
        day: d.getDate(),
        label: `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${SHORT_MONTHS[d.getMonth()]} ${d.getDate()}`,
        dow: d.getDay(),
      });
    }
    return cells;
  }, [cursorParts, prefs.weekStartsOn, selectedDate]);

  function stepNav(dir: -1 | 1) {
    if (prefs.view === "year") {
      setCursorDate(toIsoDate(cursorParts.year + dir, cursorParts.month, 1));
      return;
    }
    if (prefs.view === "week") {
      const p = parseIsoParts(selectedDate) || cursorParts;
      const d = new Date(p.year, p.month, p.day + dir * 7);
      const iso = toIsoDate(d.getFullYear(), d.getMonth(), d.getDate());
      setSelectedDate(iso);
      setCursorDate(iso);
      return;
    }
    const d = new Date(cursorParts.year, cursorParts.month + dir, 1);
    setCursorDate(toIsoDate(d.getFullYear(), d.getMonth(), 1));
  }

  function jumpToNextDeadline() {
    function handleExportIcs() {
    if (visibleItems.length === 0) return;
    const icsContent = buildCalendarIcs({
      calendarName: `${workspace.matter.title}, Case Calendar`,
      matterId: workspace.matter.id,
      events: visibleItems.map((item) => ({
        id: item.id,
        date: item.date,
        title: item.title,
        description: item.subtitle,
        kind: item.kind,
        priority: item.priority,
        completed: item.completed,
      })),
    });

    const blob = new Blob([icsContent], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = sanitizeIcsFilename(workspace.matter.title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setExportedCount(visibleItems.length);
    window.setTimeout(() => setExportedCount(null), 3500);
  }

  const today = todayIso();
    const next =
      visibleItems.find((i) => i.kind === "deadline" && !i.completed && i.date >= today) ||
      visibleItems.find((i) => i.kind === "deadline" && !i.completed);
    if (next) {
      setCursorDate(next.date);
      setSelectedDate(next.date);
    }
  }

  async function toggleDeadlineComplete(dl: MatterDeadline) {
    setBusy(dl.id);
    try {
      const res = await fetch(
        `/api/matters/${workspace.matter.id}/deadlines/${dl.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ completed: !dl.completed }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.workspace) onWorkspaceUpdated(data.workspace);
    } finally {
      setBusy(null);
    }
  }

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    setBusy("quick-add");
    try {
      const res = await fetch(`/api/matters/${workspace.matter.id}/deadlines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quickTitle.trim(),
          dueDate: selectedDate,
          kind: "custom",
          priority: "high",
          entryType: isClient ? "client_personal" : "official",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.workspace) {
        onWorkspaceUpdated(data.workspace);
        setQuickTitle("");
        setAddingForSelected(false);
      }
    } finally {
      setBusy(null);
    }
  }

  function handleExportIcs() {
    if (visibleItems.length === 0) return;
    const icsContent = buildCalendarIcs({
      calendarName: `${workspace.matter.title}, Case Calendar`,
      matterId: workspace.matter.id,
      events: visibleItems.map((item) => ({
        id: item.id,
        date: item.date,
        title: item.title,
        description: item.subtitle,
        kind: item.kind,
        priority: item.priority,
        completed: item.completed,
      })),
    });

    const blob = new Blob([icsContent], {
      type: "text/calendar;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = sanitizeIcsFilename(workspace.matter.title);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setExportedCount(visibleItems.length);
    window.setTimeout(() => setExportedCount(null), 3500);
  }

  const today = todayIso();
  const selectedDayItems = itemsByDate.get(selectedDate) || [];

  return (
    <div className="cal min-w-0 space-y-3">
      {/* Calendar Header & View Switcher */}
      <div className="rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]/75 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepNav(-1)}
              aria-label="Previous period"
              className="rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] p-1.5 text-[var(--ja-ink)] hover:border-[var(--ja-cyan)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <h3 className="min-w-[130px] text-center text-sm font-bold text-[var(--ja-ink)]">
              {prefs.view === "year"
                ? `${cursorParts.year}`
                : `${MONTH_NAMES[cursorParts.month]} ${cursorParts.year}`}
            </h3>
            <button
              type="button"
              onClick={() => stepNav(1)}
              aria-label="Next period"
              className="rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] p-1.5 text-[var(--ja-ink)] hover:border-[var(--ja-cyan)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* View Mode Selector */}
          <div
            role="group"
            aria-label="Calendar view mode"
            className="flex items-center rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg1)] p-0.5 text-[13px]"
          >
            {(
              [
                { id: "month", label: "Month" },
                { id: "week", label: "Week" },
                { id: "agenda", label: "Agenda" },
                { id: "year", label: "Year" },
              ] as const
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={prefs.view === v.id}
                onClick={() => updatePrefs({ view: v.id })}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  prefs.view === v.id
                    ? "bg-[var(--ja-fill)] text-white"
                    : "text-[var(--ja-muted)] hover:text-[var(--ja-ink)]"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* Quick actions & View Preferences trigger */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ja-line)] pt-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCursorDate(today);
                setSelectedDate(today);
              }}
              className="rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] px-2 py-1 font-medium text-[var(--ja-ink)] hover:border-[var(--ja-cyan)]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={jumpToNextDeadline}
              className="rounded border border-[var(--ja-bad)]/35 bg-[var(--ja-bad)]/15 px-2 py-1 font-medium text-[var(--ja-bad)] hover:border-[var(--ja-bad)]"
            >
              Next deadline
            </button>
            <button
              type="button"
              onClick={() =>
                updatePrefs({
                  scope: prefs.scope === "all" ? "deadlines_only" : "all",
                })
              }
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium ${
                prefs.scope === "deadlines_only"
                  ? "border-[var(--ja-warn)]/45 bg-[var(--ja-warn)]/20 text-[var(--ja-warn)]"
                  : "border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] text-[var(--ja-muted)] hover:text-[var(--ja-ink)]"
              }`}
            >
              <ListFilter className="h-3 w-3" />
              {prefs.scope === "deadlines_only" ? "Deadlines only" : "All case dates"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={visibleItems.length === 0}
              onClick={handleExportIcs}
              title="Export visible dates as a universal .ics file for Apple Calendar, Google Calendar, Outlook, and more"
              className="inline-flex items-center gap-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] px-2 py-1 font-medium text-[var(--ja-cyan)] hover:border-[var(--ja-cyan)] disabled:opacity-40"
            >
              <Download className="h-3 w-3" />
              {exportedCount !== null
                ? `Exported (${exportedCount})`
                : "Export .ics"}
            </button>
            <button
              type="button"
              aria-expanded={prefsOpen}
              onClick={() => setPrefsOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 font-medium ${
                prefsOpen
                  ? "border-[var(--ja-cyan)] bg-[var(--ja-blue)]/20 text-[var(--ja-ink)]"
                  : "border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] text-[var(--ja-cyan)]"
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              View options
            </button>
          </div>
        </div>

        {/* View Preferences Panel */}
        <div
          aria-hidden={!prefsOpen}
          className={`lot-accordion${prefsOpen ? " open" : ""}`}
        >
          <div className="lot-accordion-inner">
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--ja-line-strong)] bg-[var(--ja-bg1)] p-3 text-[13px] sm:grid-cols-4">
              <div>
                <span className="block tabular-nums text-[13px] text-[var(--ja-muted)]">
                  Week starts on
                </span>
                <div className="mt-1 flex gap-1">
                  {(
                    [
                      { v: 0, label: "Sun" },
                      { v: 1, label: "Mon" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      tabIndex={prefsOpen ? 0 : -1}
                      onClick={() => updatePrefs({ weekStartsOn: opt.v })}
                      className={`rounded border px-2 py-0.5 ${
                        prefs.weekStartsOn === opt.v
                          ? "border-[var(--ja-cyan)] bg-[var(--ja-blue)]/25 text-[var(--ja-ink)]"
                          : "border-[var(--ja-line)] text-[var(--ja-muted)]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block tabular-nums text-[13px] text-[var(--ja-muted)]">
                  Cell density
                </span>
                <div className="mt-1 flex gap-1">
                  {(["detailed", "compact"] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      tabIndex={prefsOpen ? 0 : -1}
                      onClick={() => updatePrefs({ density: d })}
                      className={`rounded border px-2 py-0.5 capitalize ${
                        prefs.density === d
                          ? "border-[var(--ja-cyan)] bg-[var(--ja-blue)]/25 text-[var(--ja-ink)]"
                          : "border-[var(--ja-line)] text-[var(--ja-muted)]"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-1.5 text-[var(--ja-ink)]">
                <input
                  type="checkbox"
                  tabIndex={prefsOpen ? 0 : -1}
                  checked={prefs.showCompleted}
                  onChange={(e) => updatePrefs({ showCompleted: e.target.checked })}
                  className="accent-[var(--ja-cyan)]"
                />
                Show completed
              </label>

              <label className="flex items-center gap-1.5 text-[var(--ja-ink)]">
                <input
                  type="checkbox"
                  tabIndex={prefsOpen ? 0 : -1}
                  checked={prefs.highlightWeekends}
                  onChange={(e) =>
                    updatePrefs({ highlightWeekends: e.target.checked })
                  }
                  className="accent-[var(--ja-cyan)]"
                />
                Shade weekends
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px] text-[var(--ja-muted)]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[var(--ja-bad)]" /> Urgent, confirmed
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[var(--ja-warn)]" /> Deadline or date to confirm
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[var(--ja-gold)]" /> Notice
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[var(--ja-good)]" /> Payment or done
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[var(--ja-cyan)]" /> Case event or step
        </span>
      </div>

      {/* VIEW 1: MONTH GRID */}
      {prefs.view === "month" && (
        <div key="view-month" className="ja-fade-in overflow-hidden rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]/70">
          <div className="grid grid-cols-7 border-b border-[var(--ja-line)] bg-[var(--ja-bg1)] text-center tabular-nums text-[13px] text-[var(--ja-muted)]">
            {weekdayHeaders.map((w) => (
              <div key={w} className="py-1.5">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {monthCells.map((cell) => {
              const dayItems = itemsByDate.get(cell.iso) || [];
              const isSelected = selectedDate === cell.iso;
              const isToday = today === cell.iso;
              const isWeekend = cell.dow === 0 || cell.dow === 6;

              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso)}
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  aria-label={`${formatDay(cell.iso, { alwaysYear: true })}${
                    dayItems.length > 0 ? `: ${dayItems.map((it) => it.title).join(", ")}` : ""
                  }`}
                  className={`flex min-h-[68px] flex-col items-stretch border-b border-r border-[var(--ja-line)] p-1 text-left transition-colors ${
                    isSelected
                      ? "bg-[var(--ja-blue)]/20 ring-1 ring-inset ring-[var(--ja-cyan)]"
                      : prefs.highlightWeekends && isWeekend
                      ? "bg-[var(--ja-bg1)]/55 hover:bg-[var(--ja-bg2)]"
                      : "hover:bg-[var(--ja-bg2)]/80"
                  } ${!cell.inMonth ? "opacity-40" : ""}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full tabular-nums text-[13px] ${
                        isToday
                          ? "bg-[var(--ja-cyan)] font-bold text-[var(--ja-bg0)]"
                          : "text-[var(--ja-ink)]"
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayItems.length > 0 && prefs.density === "compact" && (
                      <span className="rounded bg-[var(--ja-bg2)] px-1 tabular-nums text-[13px] text-[var(--ja-cyan)]">
                        {dayItems.length}
                      </span>
                    )}
                  </div>

                  {prefs.density === "compact" ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {dayItems.slice(0, 6).map((it) => (
                        <span
                          key={it.id}
                          className={`h-2 w-2 rounded-full ${dotColorClass(it)}`}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="mt-1 space-y-0.5">
                      {dayItems.slice(0, 2).map((it) => (
                        <div
                          key={it.id}
                          className={`truncate rounded border px-1 py-px text-[13px] font-medium ${itemPillClass(
                            it
                          )}`}
                        >
                          {it.title}
                        </div>
                      ))}
                      {dayItems.length > 2 && (
                        <div className="px-0.5 tabular-nums text-[13px] text-[var(--ja-muted)]">
                          +{dayItems.length - 2} more
                        </div>
                      )}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 2: WEEK VIEW */}
      {prefs.view === "week" && (
        <div key="view-week" className="ja-fade-in space-y-2">
          {weekCells.map((wc) => {
            const dayItems = itemsByDate.get(wc.iso) || [];
            const isSelected = selectedDate === wc.iso;
            const isToday = today === wc.iso;
            return (
              <div
                key={wc.iso}
                onClick={() => setSelectedDate(wc.iso)}
                className={`cursor-pointer rounded-lg border p-2.5 transition-colors ${
                  isSelected
                    ? "border-[var(--ja-cyan)] bg-[var(--ja-bg2)]/80"
                    : "border-[var(--ja-line)] bg-[var(--ja-bg0)]/70 hover:border-[var(--ja-cyan)]/40"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="tabular-nums text-[14px] font-semibold text-[var(--ja-ink)]">
                    {wc.label}
                    {isToday && (
                      <span className="ml-2 rounded bg-[var(--ja-cyan)]/20 px-1.5 py-0.5 text-[13px] text-[var(--ja-cyan)]">
                        Today
                      </span>
                    )}
                  </span>
                  <span className="tabular-nums text-[13px] text-[var(--ja-muted)]">
                    {dayItems.length === 0 ? "Nothing" : dayItems.length === 1 ? "1 date" : `${dayItems.length} dates`}
                  </span>
                </div>
                {dayItems.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {dayItems.map((it) => (
                      <span
                        key={it.id}
                        className={`rounded border px-2 py-0.5 text-[13px] ${itemPillClass(
                          it
                        )}`}
                      >
                        {it.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* VIEW 3: AGENDA LIST */}
      {prefs.view === "agenda" && (
        <div key="view-agenda" className="ja-fade-in space-y-2">
          {visibleItems.length === 0 ? (
            <div className="rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]/70 p-4 text-[14px] text-[var(--ja-muted)]">
              No dates or deadlines match your current filter.
            </div>
          ) : (
            visibleItems.map((it) => (
              <div
                key={it.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setSelectedAgendaItemId(it.id);
                  setSelectedDate(it.date);
                  if (it.anchor) onInspectAnchor(it.anchor);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedAgendaItemId(it.id);
                    setSelectedDate(it.date);
                    if (it.anchor) onInspectAnchor(it.anchor);
                  }
                }}
                className={`cursor-pointer rounded-lg border p-3 ja-card ${
                  selectedAgendaItemId === it.id
                    ? "border-[var(--ja-cyan)] bg-[var(--ja-bg2)]/80"
                    : "border-[var(--ja-line)] bg-[var(--ja-bg0)]/70"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-[var(--ja-bg1)] px-2 py-0.5 tabular-nums text-[13px] font-semibold text-[var(--ja-cyan)]">
                      {formatDay(it.date, { alwaysYear: true })}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 text-[13px] ${itemPillClass(it)}`}>
                      {it.kind}
                    </span>
                  </div>
                  {it.anchor && (
                    <span className="inline-flex items-center gap-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] px-2 py-0.5 text-[13px] text-[var(--ja-cyan)]">
                      <FileSearch className="h-3 w-3" />
                      p.{it.anchor.pageNumber}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[14px] font-semibold text-[var(--ja-ink)]">{it.title}</p>
                {it.subtitle && (
                  <p className="ja-wrap mt-0.5 text-[13px] text-[var(--ja-muted)]">
                    {it.subtitle}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* VIEW 4: YEAR OVERVIEW */}
      {prefs.view === "year" && (
        <div key="view-year" className="ja-fade-in grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {MONTH_NAMES.map((mName, mIdx) => {
            const daysInMonth = new Date(cursorParts.year, mIdx + 1, 0).getDate();
            const firstDow = new Date(cursorParts.year, mIdx, 1).getDay();
            const offset = (firstDow - prefs.weekStartsOn + 7) % 7;
            const prefix = `${cursorParts.year}-${String(mIdx + 1).padStart(2, "0")}`;
            const monthCount = visibleItems.filter((it) =>
              it.date.startsWith(prefix)
            ).length;

            return (
              <button
                key={mName}
                type="button"
                onClick={() => {
                  setCursorDate(toIsoDate(cursorParts.year, mIdx, 1));
                  updatePrefs({ view: "month" });
                }}
                className="rounded-lg border border-[var(--ja-line)] bg-[var(--ja-bg0)]/70 p-2 text-left hover:border-[var(--ja-cyan)]"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[13px] font-bold text-[var(--ja-ink)]">
                    {SHORT_MONTHS[mIdx]}
                  </span>
                  {monthCount > 0 && (
                    <span className="rounded bg-[var(--ja-blue)]/25 px-1.5 py-px tabular-nums text-[13px] text-[var(--ja-cyan)]">
                      {monthCount}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-7 gap-0.5 text-center tabular-nums text-[11px]">
                  {Array.from({ length: offset }).map((_, i) => (
                    <span key={`pad-${i}`} />
                  ))}
                  {Array.from({ length: daysInMonth }, (_, i) => i + 1).map(
                    (day) => {
                      const iso = toIsoDate(cursorParts.year, mIdx, day);
                      const dayList = itemsByDate.get(iso) || [];
                      const hasCritical = dayList.some(
                        (it) => it.kind === "deadline" && it.priority === "critical" && !it.completed
                      );
                      const hasAny = dayList.length > 0;
                      return (
                        <span
                          key={day}
                          className={`rounded-sm py-0.5 ${
                            hasCritical
                              ? "bg-[var(--ja-bad)]/70 font-bold text-[var(--ja-ink)]"
                              : hasAny
                              ? "bg-[var(--ja-cyan)]/50 font-bold text-[var(--ja-ink)]"
                              : iso === today
                              ? "ring-1 ring-[var(--ja-cyan)] text-[var(--ja-cyan)]"
                              : "text-[var(--ja-muted)]"
                          }`}
                        >
                          {day}
                        </span>
                      );
                    }
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Day Inspector Drawer */}
      <div className="rounded-lg border border-[var(--ja-line-strong)] bg-[var(--ja-bg0)]/80 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <CalendarIcon className="h-3.5 w-3.5 text-[var(--ja-cyan)]" />
            <span className="tabular-nums text-[14px] font-semibold text-[var(--ja-ink)]">
              {formatDay(selectedDate, { alwaysYear: true })}
            </span>
            <span className="text-[13px] text-[var(--ja-muted)]">
              ({selectedDayItems.length} item{selectedDayItems.length === 1 ? "" : "s"})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAddingForSelected((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] px-2 py-1 text-[13px] font-medium text-[var(--ja-cyan)] hover:border-[var(--ja-cyan)]"
          >
            <Plus className="h-3 w-3" />
            Add a deadline here
          </button>
        </div>

        {addingForSelected && (
          <form onSubmit={handleQuickAdd} className="ja-panel-in mt-2 flex gap-2">
            <input
              required
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={`New deadline on ${formatDay(selectedDate, { alwaysYear: true })}`}
              className="min-w-0 flex-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg1)] px-2.5 py-1 text-[14px] text-[var(--ja-ink)] focus:border-[var(--ja-cyan)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy === "quick-add"}
              className="rounded bg-[var(--ja-fill)] px-3 py-1 text-[14px] font-semibold text-white hover:bg-[var(--ja-cyan)] disabled:opacity-50"
            >
              Save
            </button>
          </form>
        )}

        {selectedDayItems.length === 0 ? (
          <p className="mt-2 text-[14px] text-[var(--ja-muted)]">
            No deadlines or case events on {formatDay(selectedDate, { alwaysYear: true })}.
          </p>
        ) : (
          <div key={selectedDate} className="ja-fade-in mt-2 space-y-2">
            {selectedDayItems.map((it) => (
              <div
                key={it.id}
                className="flex items-start justify-between gap-2 rounded border border-[var(--ja-line)] bg-[var(--ja-bg1)]/80 px-2.5 py-2 text-[14px]"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  {it.deadlineRecord &&
                    (!isClient || it.deadlineRecord.entryType === "client_personal") && (
                    <button
                      type="button"
                      disabled={busy === it.deadlineRecord.id}
                      aria-pressed={it.completed}
                      aria-label={`Mark ${it.title} as done`}
                      onClick={() => void toggleDeadlineComplete(it.deadlineRecord!)}
                      className="mt-0.5 shrink-0 text-[var(--ja-cyan)]"
                    >
                      {it.completed ? (
                        <DrawnCheck size={20} />
                      ) : (
                        <Circle className="h-5 w-5" />
                      )}
                    </button>
                  )}
                  <div className="min-w-0">
                    <p
                      className={`ja-wrap font-semibold ${
                        it.completed ? "line-through text-[var(--ja-muted)]" : "text-[var(--ja-ink)]"
                      }`}
                    >
                      {it.title}
                    </p>
                    {it.subtitle && (
                      <p className="ja-wrap mt-0.5 text-[13px] text-[var(--ja-muted)]">
                        {it.subtitle}
                      </p>
                    )}
                  </div>
                </div>
                {it.anchor && (
                  <button
                    type="button"
                    onClick={() => onInspectAnchor(it.anchor!)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-[var(--ja-line-strong)] bg-[var(--ja-bg2)] px-2 py-0.5 text-[13px] text-[var(--ja-cyan)] hover:border-[var(--ja-cyan)]"
                  >
                    <FileSearch className="h-3 w-3" />
                    Inspect
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
