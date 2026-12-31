import type { LinkedClient, MatterQueueItem } from "@/lib/domain/types";

/* ---------- Screens and their addresses ---------- */

export type AttorneyRoute =
  /** The homepage: every case the attorney works on. */
  | { view: "cases" }
  | { view: "clients" }
  | { view: "client"; clientId: string }
  | { view: "case"; matterId: string }
  | { view: "new"; clientId?: string };

export function parseAttorneyRoute(params: {
  get(name: string): string | null;
}): AttorneyRoute {
  const read = (name: string) => params.get(name)?.trim() || undefined;
  const matterId = read("matter");
  if (matterId) return { view: "case", matterId };
  const clientId = read("client");
  if (read("new")) return { view: "new", clientId };
  if (clientId) return { view: "client", clientId };
  return { view: read("list") === "clients" ? "clients" : "cases" };
}

export function attorneyHref(route: AttorneyRoute): string {
  const params = new URLSearchParams();
  if (route.view === "case") params.set("matter", route.matterId);
  if (route.view === "clients") params.set("list", "clients");
  if (route.view === "new") params.set("new", "case");
  if ((route.view === "new" || route.view === "client") && route.clientId) {
    params.set("client", route.clientId);
  }
  const query = params.toString();
  return query ? `/portal?${query}` : "/portal";
}

/** Where "back" goes from a case: the list it was opened from, if it's on it. */
export function caseListRoute(
  item: MatterQueueItem | undefined,
  openedFrom?: AttorneyRoute
): AttorneyRoute {
  const client = item?.clients?.find(
    (c) => openedFrom?.view === "client" && c.id === openedFrom.clientId
  );
  return client ? { view: "client", clientId: client.id } : { view: "cases" };
}

/* ---------- What a case needs ---------- */

/** A confirmed, open date within the urgency rule. A date someone only reported isn't enough. */
export function isUrgent({ urgent }: MatterQueueItem): boolean {
  return Boolean(urgent);
}

/** A close date was reported when the case was opened, and nobody has confirmed it. */
export function hasDateToConfirm({ matter, urgent }: MatterQueueItem): boolean {
  return matter.urgency === "critical_deadline" && !urgent;
}

export function hasPotentialConflict({ matter }: MatterQueueItem): boolean {
  return matter.conflictStatus === "potential_conflict";
}

export function isAwaitingClient(item: MatterQueueItem): boolean {
  return (
    item.matter.stage === "client_clarification" ||
    item.metrics.pendingClarifications > 0 ||
    (item.pendingDeadlineSuggestions ?? 0) > 0
  );
}

/** Open cases waiting on the attorney rather than on the client. */
export function needsReview(item: MatterQueueItem): boolean {
  const { stage } = item.matter;
  if (stage === "accepted" || stage === "declined") return false;
  return (
    stage !== "client_clarification" || isUrgent(item) || hasDateToConfirm(item) || hasPotentialConflict(item)
  );
}

export function hasNoClient({ clients }: MatterQueueItem): boolean {
  return clients?.length === 0;
}

export type CaseQueueFilter = "all" | "review_queue" | "awaiting_client" | "accepted";

/** The filters above the case list. */
export const CASE_QUEUES: Array<{
  id: CaseQueueFilter;
  label: string;
  matches: (item: MatterQueueItem) => boolean;
}> = [
  { id: "all", label: "All", matches: () => true },
  { id: "review_queue", label: "To review", matches: needsReview },
  { id: "awaiting_client", label: "Waiting for client", matches: isAwaitingClient },
  {
    id: "accepted",
    label: "Accepted",
    matches: ({ matter }) => matter.stage === "accepted",
  },
];

export function countQueues(
  queue: MatterQueueItem[]
): Record<CaseQueueFilter, number> {
  return Object.fromEntries(
    CASE_QUEUES.map(({ id, matches }) => [id, queue.filter(matches).length])
  ) as Record<CaseQueueFilter, number>;
}

/* ---------- Clients ---------- */

/**
 * One entry per client account, however many cases they have. Accounts are told
 * apart by id only: two people can share a name, and an email can change.
 */
export function buildClientDirectory(queue: MatterQueueItem[]): LinkedClient[] {
  const byId = new Map<string, LinkedClient>();
  for (const item of queue) {
    for (const client of item.clients ?? []) byId.set(client.id, client);
  }
  return [...byId.values()].sort(
    (a, b) =>
      a.fullName.localeCompare(b.fullName, "en", { sensitivity: "base" }) ||
      a.email.localeCompare(b.email)
  );
}

export function casesForClient(
  queue: MatterQueueItem[],
  clientId: string
): MatterQueueItem[] {
  return queue
    .filter((item) => item.clients?.some((c) => c.id === clientId))
    .sort((a, b) => b.matter.updatedAt.localeCompare(a.matter.updatedAt));
}

function matchesText(query: string, fields: string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = fields.join("\n").toLowerCase();
  return words.every((word) => text.includes(word));
}

export function searchClients(
  clients: LinkedClient[],
  query: string
): LinkedClient[] {
  return clients.filter((c) => matchesText(query, [c.fullName, c.email]));
}

export function searchCases(
  cases: MatterQueueItem[],
  query: string
): MatterQueueItem[] {
  return cases.filter(({ matter }) =>
    matchesText(query, [
      matter.title,
      matter.clientName,
      matter.opposingParty,
      matter.docketNumber ?? "",
      matter.disputeType,
      matter.jurisdiction,
    ])
  );
}

/* ---------- Table pages ---------- */

export const TABLE_PAGE_SIZE = 8;

export function pageOf<T>(items: T[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(items.length / TABLE_PAGE_SIZE));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  const start = (page - 1) * TABLE_PAGE_SIZE;
  return { page, pageCount, rows: items.slice(start, start + TABLE_PAGE_SIZE) };
}

/** Page buttons to show; null stands for a gap. Never more than seven entries. */
export function pageButtons(page: number, pageCount: number): Array<number | null> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, null, pageCount];
  if (page >= pageCount - 3) {
    return [1, null, ...Array.from({ length: 5 }, (_, i) => pageCount - 4 + i)];
  }
  return [1, null, page - 1, page, page + 1, null, pageCount];
}

/** The day a timestamp fell on for the reader, e.g. "Dec 18, 2026". */
export function formatTimestampDay(timestamp: string): string | null {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
