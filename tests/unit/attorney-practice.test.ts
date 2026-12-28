import { describe, expect, it } from "vitest";
import {
  attorneyHref,
  buildClientDirectory,
  caseListRoute,
  casesForClient,
  countQueues,
  pageButtons,
  pageOf,
  parseAttorneyRoute,
  searchCases,
  searchClients,
  type AttorneyRoute,
} from "@/lib/attorney/practice";
import type { LinkedClient, Matter, MatterQueueItem } from "@/lib/domain/types";

const maya: LinkedClient = { id: "u-maya", fullName: "Maya Reed", email: "maya@example.com" };
const maya2: LinkedClient = { id: "u-maya-2", fullName: "Maya Reed", email: "m.reed@example.com" };
const leo: LinkedClient = { id: "u-leo", fullName: "Leo Tran", email: "leo@example.com" };

function item(
  id: string,
  clients: LinkedClient[],
  matter: Partial<Matter> = {}
): MatterQueueItem {
  return {
    matter: {
      id,
      title: `Case ${id}`,
      disputeType: "Contract Dispute",
      jurisdiction: "Travis, TX",
      stage: "attorney_review",
      urgency: "normal",
      conflictStatus: "clear",
      updatedAt: "2026-01-01T00:00:00.000Z",
      ...matter,
    } as Matter,
    metrics: { pendingClarifications: 0 },
    clients,
  } as MatterQueueItem;
}

describe("attorney client directory", () => {
  it("lists each account once and keeps people with the same name apart", () => {
    const queue = [
      item("1", [maya]),
      item("2", [maya, leo]),
      item("3", [maya2]),
      item("4", []),
    ];
    expect(buildClientDirectory(queue).map((c) => c.id)).toEqual([
      "u-leo",
      "u-maya-2",
      "u-maya",
    ]);
    expect(casesForClient(queue, "u-maya").map((c) => c.matter.id)).toEqual(["1", "2"]);
    expect(casesForClient(queue, "u-maya-2").map((c) => c.matter.id)).toEqual(["3"]);
  });

  it("shows the most recently updated case first", () => {
    const queue = [
      item("old", [maya]),
      item("new", [maya], { updatedAt: "2026-05-01T00:00:00.000Z" }),
    ];
    expect(casesForClient(queue, "u-maya")[0].matter.id).toBe("new");
  });

  it("searches names, emails and case details without regard to case", () => {
    expect(searchClients([maya, maya2, leo], " REED m.reed ")).toEqual([maya2]);
    expect(searchClients([maya, leo], "")).toHaveLength(2);
    const cases = [
      item("abc-11112222", [maya], { title: "Reed v. Ashford" }),
      item("abc-33334444", [maya], { disputeType: "Real Estate", jurisdiction: "Ohio" }),
    ];
    expect(searchCases(cases, "ashford")).toEqual([cases[0]]);
    expect(searchCases(cases, "33334444")).toEqual([cases[1]]);
    expect(searchCases(cases, "real ohio")).toEqual([cases[1]]);
    expect(searchCases(cases, "nothing")).toEqual([]);
  });

  it("sorts cases by what they are waiting for", () => {
    const counts = countQueues([
      item("1", [maya], { urgency: "critical_deadline", stage: "client_clarification" }),
      item("2", [], { conflictStatus: "potential_conflict" }),
      item("3", [leo], { stage: "accepted" }),
      item("4", [leo], { stage: "client_clarification" }),
    ]);
    expect(counts).toEqual({
      all: 4,
      review_queue: 2,
      awaiting_client: 2,
      accepted: 1,
    });
  });
});

describe("attorney table pages", () => {
  it("shows eight rows a page and stays in range", () => {
    const rows = Array.from({ length: 12 }, (_, i) => i);
    expect(pageOf(rows, 1)).toEqual({ page: 1, pageCount: 2, rows: rows.slice(0, 8) });
    expect(pageOf(rows, 9).rows).toEqual([8, 9, 10, 11]);
    expect(pageOf([], 3)).toEqual({ page: 1, pageCount: 1, rows: [] });
  });

  it("shortens long page lists around the current page", () => {
    expect(pageButtons(1, 2)).toEqual([1, 2]);
    expect(pageButtons(2, 20)).toEqual([1, 2, 3, 4, 5, null, 20]);
    expect(pageButtons(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(pageButtons(19, 20)).toEqual([1, null, 16, 17, 18, 19, 20]);
  });
});

describe("attorney screen addresses", () => {
  it("round-trips every screen", () => {
    const routes: AttorneyRoute[] = [
      { view: "clients" },
      { view: "client", clientId: "u&1" },
      { view: "case", matterId: "m1" },
      { view: "new", clientId: "u1" },
    ];
    for (const route of routes) {
      const { searchParams } = new URL(attorneyHref(route), "http://x");
      expect(parseAttorneyRoute(searchParams)).toEqual(route);
    }
    // Links to the old case queues lead to the client list.
    expect(parseAttorneyRoute(new URLSearchParams("cases=urgent"))).toEqual({ view: "clients" });
  });

  it("goes back from a case to a list that contains it", () => {
    const shared = item("1", [leo, maya]);
    const fromMaya: AttorneyRoute = { view: "client", clientId: "u-maya" };
    expect(caseListRoute(shared, fromMaya)).toEqual(fromMaya);
    // Switched to another client's case since: go to that client instead.
    expect(caseListRoute(item("2", [leo]), fromMaya)).toEqual({
      view: "client",
      clientId: "u-leo",
    });
    expect(caseListRoute(item("3", []))).toEqual({ view: "clients" });
  });
});
