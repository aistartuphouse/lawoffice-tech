import type {
  AttorneyWorkspaceTab,
  CalendarDateScope,
  CalendarDensityMode,
  CalendarViewMode,
  ChatDefaultState,
  UserPreferences,
} from "@/lib/domain/types";

export const ATTORNEY_TAB_OPTIONS: ReadonlyArray<{
  id: AttorneyWorkspaceTab;
  label: string;
}> = [
  { id: "packet", label: "Case" },
  { id: "memo", label: "Attorney Memo" },
  { id: "evidence", label: "Evidence Review" },
  { id: "drafts", label: "Drafting" },
];

const ATTORNEY_TAB_IDS = new Set<string>(ATTORNEY_TAB_OPTIONS.map((o) => o.id));

/** Sections were merged, so a choice saved earlier opens where its content is now. */
export function attorneyTab(saved: string | undefined): AttorneyWorkspaceTab {
  if (saved === "issues") return "memo";
  return ATTORNEY_TAB_IDS.has(saved ?? "") ? (saved as AttorneyWorkspaceTab) : "packet";
}
const CALENDAR_VIEWS = new Set<CalendarViewMode>([
  "month",
  "week",
  "agenda",
  "year",
]);
const CHAT_STATES = new Set<ChatDefaultState>([
  "closed",
  "compact",
  "expanded",
]);
const CALENDAR_DENSITIES = new Set<CalendarDensityMode>(["detailed", "compact"]);
const CALENDAR_SCOPES = new Set<CalendarDateScope>(["all", "deadlines_only"]);

export function sanitizeUserPreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const out: UserPreferences = {};

  if (typeof obj.defaultShowTextLayer === "boolean") {
    out.defaultShowTextLayer = obj.defaultShowTextLayer;
  }
  if (typeof obj.steveEmailReminders === "boolean") {
    out.steveEmailReminders = obj.steveEmailReminders;
  }
  if (typeof obj.compactMode === "boolean") {
    out.compactMode = obj.compactMode;
  }
  if (typeof obj.sidebarPinned === "boolean") {
    out.sidebarPinned = obj.sidebarPinned;
  }
  if (typeof obj.reducedMotion === "boolean") {
    out.reducedMotion = obj.reducedMotion;
  }
  if (
    typeof obj.defaultAttorneyTab === "string" &&
    ATTORNEY_TAB_IDS.has(obj.defaultAttorneyTab)
  ) {
    out.defaultAttorneyTab = obj.defaultAttorneyTab as AttorneyWorkspaceTab;
  }
  if (obj.defaultTimelineOrder === "asc" || obj.defaultTimelineOrder === "desc") {
    out.defaultTimelineOrder = obj.defaultTimelineOrder;
  }
  if (typeof obj.defaultShowUndatedInTimeline === "boolean") {
    out.defaultShowUndatedInTimeline = obj.defaultShowUndatedInTimeline;
  }
  if (
    typeof obj.defaultChatState === "string" &&
    CHAT_STATES.has(obj.defaultChatState as ChatDefaultState)
  ) {
    out.defaultChatState = obj.defaultChatState as ChatDefaultState;
  }
  if (
    obj.defaultDraftVisibility === "shared" ||
    obj.defaultDraftVisibility === "attorney_only"
  ) {
    out.defaultDraftVisibility = obj.defaultDraftVisibility;
  }
  if (
    typeof obj.calendarView === "string" &&
    CALENDAR_VIEWS.has(obj.calendarView as CalendarViewMode)
  ) {
    out.calendarView = obj.calendarView as CalendarViewMode;
  }
  if (obj.calendarWeekStartsOn === 0 || obj.calendarWeekStartsOn === 1) {
    out.calendarWeekStartsOn = obj.calendarWeekStartsOn;
  }
  if (
    typeof obj.calendarDensity === "string" &&
    CALENDAR_DENSITIES.has(obj.calendarDensity as CalendarDensityMode)
  ) {
    out.calendarDensity = obj.calendarDensity as CalendarDensityMode;
  }
  if (
    typeof obj.calendarScope === "string" &&
    CALENDAR_SCOPES.has(obj.calendarScope as CalendarDateScope)
  ) {
    out.calendarScope = obj.calendarScope as CalendarDateScope;
  }
  if (typeof obj.calendarShowCompleted === "boolean") {
    out.calendarShowCompleted = obj.calendarShowCompleted;
  }
  if (typeof obj.calendarShowWeekends === "boolean") {
    out.calendarShowWeekends = obj.calendarShowWeekends;
  }
  if (Array.isArray(obj.seenAlerts)) {
    out.seenAlerts = obj.seenAlerts
      .filter((id): id is string => typeof id === "string" && id.length <= 160)
      .slice(0, 500);
  }

  return out;
}
