import type { SteveNotice } from "@/lib/assistant/guidance";
import { formatDay } from "@/lib/client/case-overview";
import { getClientStageDisplay } from "@/lib/domain/client-stage-labels";
import type { MatterQueueItem, ShareRequest } from "@/lib/domain/types";
import { hasDateToConfirm, hasNoClient, hasPotentialConflict, isUrgent } from "./practice";

export interface CaseAlert {
  /** Changes when there is something new to see, so a seen alert can come back. */
  id: string;
  level: "urgent" | "important" | "standard";
  title: string;
  detail: string;
  matterId: string;
  caseTitle: string;
  /** What to open besides the case. */
  opens?: "questions" | "sharing";
  /** Something Steve found, which knows where in the case it belongs. */
  notice?: SteveNotice;
}

/** Reading about a question doesn't answer it, so that one stays new until it is answered. */
export const isNewAlert = (a: CaseAlert, seen: string[] = []) => a.opens === "questions" || !seen.includes(a.id);

function makeAlert(
  kind: string,
  item: MatterQueueItem,
  rest: Pick<CaseAlert, "level" | "title" | "detail" | "opens">,
  signature: string | number = ""
): CaseAlert {
  return {
    ...rest,
    id: `${kind}:${item.matter.id}:${signature}`.slice(0, 160),
    matterId: item.matter.id,
    caseTitle: item.matter.title,
  };
}

const LEVELS = ["urgent", "important", "standard"];

/** What a client should know about their cases, starting with what waits for them. */
export function buildClientAlerts(queue: MatterQueueItem[]): CaseAlert[] {
  return queue
    .flatMap((item): CaseAlert[] => {
      const { stage } = item.matter;
      const { pendingClarifications: left, totalClarifications: asked } = item.metrics;
      const count = `${left} ${left === 1 ? "question" : "questions"} for you`;
      const waiting = stage === "client_clarification";
      const about = getClientStageDisplay(stage);
      const alerts: CaseAlert[] = [];
      if (left > 0 && stage !== "declined") {
        // New again when more are asked, not each time one is answered.
        alerts.push(
          makeAlert(
            "questions",
            item,
            {
              level: "important",
              title: waiting ? about!.label : count,
              detail: waiting ? count : "Your answers help your legal team.",
              opens: "questions",
            },
            asked
          )
        );
      }
      // Reading files is shown on the case itself while it happens.
      if (about && stage !== "uploaded_processing" && !(waiting && left > 0)) {
        alerts.push(
          makeAlert(
            "stage",
            item,
            {
              level: waiting ? "important" : "standard",
              title: about.label,
              detail: about.description,
            },
            stage
          )
        );
      }
      return alerts;
    })
    .sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
}

/** For the legal team, requests to decide on. For the client, what was decided. */
export function buildShareAlerts(requests: ShareRequest[]): CaseAlert[] {
  return requests.map((r) => ({
    id: `share:${r.id}:${r.status}`,
    matterId: r.matterId,
    caseTitle: r.caseTitle,
    opens: "sharing",
    ...(r.status === "pending"
      ? {
          level: "important",
          title: "Request to share a case",
          detail: `${r.requestedByName} asks to share it with ${r.attorneyEmail}.`,
        }
      : r.status === "approved"
        ? {
            level: "standard",
            title: "Your case was shared",
            detail: `${r.attorneyEmail} can now open it.`,
          }
        : {
            level: "standard",
            title: "Share request not approved",
            detail: `${r.attorneyEmail} was not given access. Message your legal team to ask why.`,
          }),
  }));
}

/** What needs an attorney's attention across their cases, most pressing first. */
export function buildCaseAlerts(queue: MatterQueueItem[]): CaseAlert[] {
  const open = queue.filter(({ matter }) => matter.stage !== "declined");
  return [
    ...open
      .filter(isUrgent)
      .sort((a, b) => a.urgent!.date.localeCompare(b.urgent!.date))
      .map((item) => {
        const { date, title, source, late } = item.urgent!;
        return makeAlert(
          "urgent",
          item,
          {
            level: "urgent",
            title: late ? "Deadline has passed" : "Urgent deadline",
            detail: `${formatDay(date, { alwaysYear: true })}: ${title}. ${source}`,
          },
          date
        );
      }),
    ...open.filter(hasDateToConfirm).map((item) => {
      const { hardDeadlineDate: date, hardDeadlineReason: reason } = item.matter;
      return makeAlert(
        "confirm-date",
        item,
        {
          level: "important",
          title: "Confirm a reported date",
          detail:
            [date && formatDay(date, { alwaysYear: true }), reason].filter(Boolean).join(": ") ||
            "The case was opened with a close deadline. Check it against the file.",
        },
        date
      );
    }),
    ...open.filter(hasPotentialConflict).map((item) =>
      makeAlert("conflict", item, {
        level: "important",
        title: "Potential conflict",
        detail: "Check for a conflict of interest before going further.",
      })
    ),
    ...open
      .filter(hasNoClient)
      .map((item) =>
        makeAlert("unlinked", item, {
          level: "standard",
          title: "No client account yet",
          detail: "Share the case with the client's account so they can see it.",
        })
      ),
  ];
}

/**
 * Reviews, red flags and client requests on counsel's cases, next to the alerts
 * about the cases themselves. One case's alerts stay together, and the case with
 * the most pressing one comes first.
 */
export function withNotices(alerts: CaseAlert[], notices: SteveNotice[]): CaseAlert[] {
  const all = [...alerts];
  for (const n of notices) {
    // Messages are listed as conversations, and nobody is waiting for what is optional.
    if (n.optional || n.key === "messages") continue;
    const isDate = n.key.startsWith("deadline:");
    // An urgent date is already an alert, with its source.
    if (isDate && n.level === "urgent" && alerts.some((a) => a.matterId === n.matterId && a.level === "urgent")) continue;
    all.push({
      id: `notice:${n.matterId}:${n.key}:${n.signature}`.slice(0, 160),
      level: n.level,
      title: n.tag ?? (isDate ? "Date" : "To review"),
      detail: n.text,
      matterId: n.matterId,
      caseTitle: n.caseTitle,
      notice: n,
    });
  }
  const rank = (a: CaseAlert) => LEVELS.indexOf(a.level);
  const best = new Map<string, number>();
  for (const a of all) best.set(a.matterId, Math.min(best.get(a.matterId) ?? 9, rank(a)));
  return all.sort(
    (a, b) =>
      best.get(a.matterId)! - best.get(b.matterId)! ||
      a.caseTitle.localeCompare(b.caseTitle) ||
      a.matterId.localeCompare(b.matterId) ||
      rank(a) - rank(b)
  );
}
