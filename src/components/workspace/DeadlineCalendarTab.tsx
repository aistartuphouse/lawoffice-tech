"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  FileSearch,
  ListFilter,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { buildCalendarIcs, sanitizeIcsFilename } from "@/lib/export/ics";
import { formatDay } from "@/lib/client/case-overview";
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
    return "border-emerald-500/30 bg-emerald-950/40 text-emerald-300 line-through opacity-75";
  }
  if (item.kind === "deadline") {
    if (item.priority === "critical") {
      return "border-rose-400/55 bg-rose-500/25 text-rose-100";
    }
    return "border-amber-400/50 bg-amber-500/20 text-amber-100";
  }
  if (item.kind === "notice") return "border-purple-400/45 bg-purple-500/20 text-purple-100";
  if (item.kind === "payment") return "border-emerald-400/45 bg-emerald-500/20 text-emerald-100";
  if (item.kind === "step") return "border-sky-400/45 bg-sky-500/20 text-sky-100";
  return "border-sky-400/30 bg-[#081C38] text-slate-200";
}

function dotColorClass(item: CalendarEventItem): string {
  if (item.completed) return "bg-emerald-400";
  if (item.kind === "deadline" && item.priority === "critical") return "bg-rose-400";
  if (item.kind === "deadline") return "bg-amber-400";
  if (item.kind === "notice") return "bg-purple-400";
  if (item.kind === "payment") return "bg-emerald-400";
  return "bg-[#00A8FF]";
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
        subtitle: d.description,
        kind: "deadline",
        priority: d.priority,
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
      if (e.kind !== "event" || e.status === "declined" || !e.eventDate) continue;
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
    <div className="min-w-0 space-y-3">
      {/* Calendar Header & View Switcher */}
      <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/75 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => stepNav(-1)}
              aria-label="Previous period"
              className="rounded border border-sky-400/25 bg-[#081C38] p-1.5 text-slate-200 hover:border-[#00A8FF]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <h3 className="min-w-[130px] text-center text-sm font-bold text-white">
              {prefs.view === "year"
                ? `${cursorParts.year}`
                : `${MONTH_NAMES[cursorParts.month]} ${cursorParts.year}`}
            </h3>
            <button
              type="button"
              onClick={() => stepNav(1)}
              aria-label="Next period"
              className="rounded border border-sky-400/25 bg-[#081C38] p-1.5 text-slate-200 hover:border-[#00A8FF]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* View Mode Selector */}
          <div
            role="group"
            aria-label="Calendar view mode"
            className="flex items-center rounded-lg border border-sky-400/20 bg-[#061329] p-0.5 text-[13px]"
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
                    ? "bg-[#087CFF] text-white"
                    : "text-[#93A6C7] hover:text-white"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* Quick actions & View Preferences trigger */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-sky-400/15 pt-2 text-[13px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setCursorDate(today);
                setSelectedDate(today);
              }}
              className="rounded border border-sky-400/25 bg-[#081C38] px-2 py-1 font-medium text-slate-200 hover:border-[#00A8FF]"
            >
              Today
            </button>
            <button
              type="button"
              onClick={jumpToNextDeadline}
              className="rounded border border-rose-400/35 bg-rose-500/15 px-2 py-1 font-medium text-rose-200 hover:border-rose-300"
            >
              Next Deadline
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
                  ? "border-amber-400/45 bg-amber-500/20 text-amber-100"
                  : "border-sky-400/25 bg-[#081C38] text-[#93A6C7] hover:text-white"
              }`}
            >
              <ListFilter className="h-3 w-3" />
              {prefs.scope === "deadlines_only" ? "Deadlines Only" : "All Case Dates"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={visibleItems.length === 0}
              onClick={handleExportIcs}
              title="Export visible dates as a universal .ics file for Apple Calendar, Google Calendar, Outlook, and more"
              className="inline-flex items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-1 font-medium text-[#00A8FF] hover:border-[#00A8FF] disabled:opacity-40"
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
                  ? "border-[#00A8FF] bg-[#087CFF]/20 text-white"
                  : "border-sky-400/25 bg-[#081C38] text-[#00A8FF]"
              }`}
            >
              <SlidersHorizontal className="h-3 w-3" />
              View Preferences
            </button>
          </div>
        </div>

        {/* View Preferences Panel */}
        <div
          aria-hidden={!prefsOpen}
          className={`lot-accordion${prefsOpen ? " open" : ""}`}
        >
          <div className="lot-accordion-inner">
            <div className="mt-2.5 grid grid-cols-2 gap-2.5 rounded-lg border border-sky-400/25 bg-[#061329] p-3 text-[13px] sm:grid-cols-4">
              <div>
                <span className="block font-mono-code text-[13px] uppercase text-[#93A6C7]">
                  Week Starts On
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
                          ? "border-[#00A8FF] bg-[#087CFF]/25 text-white"
                          : "border-sky-400/20 text-[#93A6C7]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block font-mono-code text-[13px] uppercase text-[#93A6C7]">
                  Cell Density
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
                          ? "border-[#00A8FF] bg-[#087CFF]/25 text-white"
                          : "border-sky-400/20 text-[#93A6C7]"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-1.5 text-slate-200">
                <input
                  type="checkbox"
                  tabIndex={prefsOpen ? 0 : -1}
                  checked={prefs.showCompleted}
                  onChange={(e) => updatePrefs({ showCompleted: e.target.checked })}
                  className="accent-[#00A8FF]"
                />
                Show completed
              </label>

              <label className="flex items-center gap-1.5 text-slate-200">
                <input
                  type="checkbox"
                  tabIndex={prefsOpen ? 0 : -1}
                  checked={prefs.highlightWeekends}
                  onChange={(e) =>
                    updatePrefs({ highlightWeekends: e.target.checked })
                  }
                  className="accent-[#00A8FF]"
                />
                Shade weekends
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px] text-[#93A6C7]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-rose-400" /> Critical Deadline
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-amber-400" /> Deadline / Due
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-purple-400" /> Notice
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-400" /> Payment / Done
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#00A8FF]" /> Case Event / Step
        </span>
      </div>

      {/* VIEW 1: MONTH GRID */}
      {prefs.view === "month" && (
        <div key="view-month" className="ja-fade-in overflow-hidden rounded-lg border border-sky-400/20 bg-[#02050B]/70">
          <div className="grid grid-cols-7 border-b border-sky-400/15 bg-[#061329] text-center font-mono-code text-[13px] uppercase text-[#93A6C7]">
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
                  className={`flex min-h-[68px] flex-col items-stretch border-b border-r border-sky-400/10 p-1 text-left transition-colors ${
                    isSelected
                      ? "bg-[#087CFF]/20 ring-1 ring-inset ring-[#00A8FF]"
                      : prefs.highlightWeekends && isWeekend
                      ? "bg-[#061329]/55 hover:bg-[#081C38]"
                      : "hover:bg-[#081C38]/80"
                  } ${!cell.inMonth ? "opacity-40" : ""}`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono-code text-[13px] ${
                        isToday
                          ? "bg-[#00A8FF] font-bold text-[#02050B]"
                          : "text-slate-200"
                      }`}
                    >
                      {cell.day}
                    </span>
                    {dayItems.length > 0 && prefs.density === "compact" && (
                      <span className="rounded bg-[#081C38] px-1 font-mono-code text-[13px] text-[#00A8FF]">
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
                        <div className="px-0.5 font-mono-code text-[13px] text-[#93A6C7]">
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
                    ? "border-[#00A8FF] bg-[#081C38]/80"
                    : "border-sky-400/20 bg-[#02050B]/70 hover:border-sky-400/40"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono-code text-[14px] font-semibold text-white">
                    {wc.label}
                    {isToday && (
                      <span className="ml-2 rounded bg-[#00A8FF]/20 px-1.5 py-0.5 text-[13px] text-[#00A8FF]">
                        Today
                      </span>
                    )}
                  </span>
                  <span className="font-mono-code text-[13px] text-[#93A6C7]">
                    {dayItems.length} item(s)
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
            <div className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-4 text-[14px] text-[#93A6C7]">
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
                    ? "border-[#00A8FF] bg-[#081C38]/80"
                    : "border-sky-400/20 bg-[#02050B]/70"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-[#061329] px-2 py-0.5 font-mono-code text-[13px] font-semibold text-[#00A8FF]">
                      {it.date}
                    </span>
                    <span className={`rounded border px-1.5 py-0.5 text-[13px] uppercase ${itemPillClass(it)}`}>
                      {it.kind}
                    </span>
                  </div>
                  {it.anchor && (
                    <span className="inline-flex items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-0.5 text-[13px] text-[#00A8FF]">
                      <FileSearch className="h-3 w-3" />
                      p.{it.anchor.pageNumber}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[14px] font-semibold text-white">{it.title}</p>
                {it.subtitle && (
                  <p className="ja-wrap mt-0.5 text-[13px] text-slate-300">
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
                className="rounded-lg border border-sky-400/20 bg-[#02050B]/70 p-2 text-left hover:border-[#00A8FF]"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[13px] font-bold text-white">
                    {SHORT_MONTHS[mIdx]}
                  </span>
                  {monthCount > 0 && (
                    <span className="rounded bg-[#087CFF]/25 px-1.5 py-px font-mono-code text-[13px] text-[#00A8FF]">
                      {monthCount}
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-7 gap-0.5 text-center font-mono-code text-[8px]">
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
                              ? "bg-rose-500/70 font-bold text-white"
                              : hasAny
                              ? "bg-[#00A8FF]/50 font-bold text-white"
                              : iso === today
                              ? "ring-1 ring-[#00A8FF] text-[#00A8FF]"
                              : "text-[#93A6C7]"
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
      <div className="rounded-lg border border-sky-400/25 bg-[#02050B]/80 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <CalendarIcon className="h-3.5 w-3.5 text-[#00A8FF]" />
            <span className="font-mono-code text-[14px] font-semibold text-white">
              {formatDay(selectedDate, { alwaysYear: true })}
            </span>
            <span className="text-[13px] text-[#93A6C7]">
              ({selectedDayItems.length} item{selectedDayItems.length === 1 ? "" : "s"})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setAddingForSelected((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-1 text-[13px] font-medium text-[#00A8FF] hover:border-[#00A8FF]"
          >
            <Plus className="h-3 w-3" />
            Mark Deadline Here
          </button>
        </div>

        {addingForSelected && (
          <form onSubmit={handleQuickAdd} className="ja-panel-in mt-2 flex gap-2">
            <input
              required
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={`New deadline on ${formatDay(selectedDate, { alwaysYear: true })}`}
              className="min-w-0 flex-1 rounded border border-sky-400/30 bg-[#061329] px-2.5 py-1 text-[14px] text-white focus:border-[#00A8FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy === "quick-add"}
              className="rounded bg-[#087CFF] px-3 py-1 text-[14px] font-semibold text-white hover:bg-[#00A8FF] disabled:opacity-50"
            >
              Save
            </button>
          </form>
        )}

        {selectedDayItems.length === 0 ? (
          <p className="mt-2 text-[14px] text-[#93A6C7]">
            No deadlines or case events on {formatDay(selectedDate, { alwaysYear: true })}.
          </p>
        ) : (
          <div className="mt-2 space-y-2">
            {selectedDayItems.map((it) => (
              <div
                key={it.id}
                className="flex items-start justify-between gap-2 rounded border border-sky-400/15 bg-[#061329]/80 px-2.5 py-2 text-[14px]"
              >
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  {it.deadlineRecord &&
                    (!isClient || it.deadlineRecord.entryType === "client_personal") && (
                    <button
                      type="button"
                      disabled={busy === it.deadlineRecord.id}
                      onClick={() => void toggleDeadlineComplete(it.deadlineRecord!)}
                      className="mt-0.5 shrink-0 text-[#00A8FF]"
                    >
                      {it.completed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Circle className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                  <div className="min-w-0">
                    <p
                      className={`ja-wrap font-semibold ${
                        it.completed ? "line-through text-slate-400" : "text-white"
                      }`}
                    >
                      {it.title}
                    </p>
                    {it.subtitle && (
                      <p className="ja-wrap mt-0.5 text-[13px] text-slate-300">
                        {it.subtitle}
                      </p>
                    )}
                  </div>
                </div>
                {it.anchor && (
                  <button
                    type="button"
                    onClick={() => onInspectAnchor(it.anchor!)}
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-sky-400/25 bg-[#081C38] px-2 py-0.5 text-[13px] text-[#00A8FF] hover:border-[#00A8FF]"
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
