import { formatDay } from "@/lib/client/case-overview";
import { getClientStageDisplay } from "@/lib/domain/client-stage-labels";
import type { MatterQueueItem, ShareRequest } from "@/lib/domain/types";
import { hasNoClient, hasPotentialConflict, isUrgent } from "./practice";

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
}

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
              level: stage === "escalated_urgent" ? "urgent" : waiting ? "important" : "standard",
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
      .sort((a, b) =>
        (a.matter.hardDeadlineDate || "9999").localeCompare(b.matter.hardDeadlineDate || "9999")
      )
      .map((item) => {
        const { hardDeadlineDate: date, hardDeadlineReason: reason } = item.matter;
        return makeAlert(
          "urgent",
          item,
          {
            level: "urgent",
            title: "Urgent deadline",
            detail:
              [date && formatDay(date, { alwaysYear: true }), reason].filter(Boolean).join(": ") ||
              "The date still has to be confirmed.",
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
