import { NextResponse } from "next/server";
import {
  logAdminCrossAccess,
  requireMatterAccess,
  requireRole,
} from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatterWorkspaceForUser,
  isDeliveredToClient,
  listDraftsByMatter,
  upsertDraft,
} from "@/lib/domain/db";
import { openWorkItem } from "@/lib/domain/case-activity";
import type {
  LegalDraftMetadata,
  LegalDraftTaskType,
  WorkItem,
} from "@/lib/domain/types";
import {
  isLegalDraftFormatStyle,
  isLegalDraftTaskType,
} from "@/lib/domain/validation";
import { publicErrorMessage } from "@/lib/errors";
import { generateLegalDraft } from "@/lib/drafting/generator";
import { suggestVenue } from "@/lib/drafting/case-documents";
import { LEGAL_TASK_CATALOG } from "@/lib/drafting/task-catalog";

export const maxDuration = 300;

/** Documents that go outside the firm get a review task as soon as they exist. */
const REVIEW_FOR: Partial<
  Record<LegalDraftTaskType, Pick<WorkItem, "kind" | "title" | "detail">>
> = {
  draft_complaint: {
    kind: "review_complaint",
    title: "Review the draft complaint",
    detail: "Check the caption, allegations, sources and signature block, then approve it.",
  },
  persuasive_demand_letter: {
    kind: "approve_demand_letter",
    title: "Approve the demand letter",
    detail: "Check the facts, the amount and the deadline, then approve it.",
  },
};

function sanitizeMetadataInput(raw: unknown): Partial<LegalDraftMetadata> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const pick = (k: keyof LegalDraftMetadata, max = 300) => {
    const v = obj[k];
    if (typeof v !== "string") return undefined;
    const t = v.trim().slice(0, max);
    return t || undefined;
  };
  return {
    courtName: pick("courtName"),
    caseNumber: pick("caseNumber", 120),
    captionPlaintiff: pick("captionPlaintiff"),
    captionDefendant: pick("captionDefendant"),
    judgeOrRecipient: pick("judgeOrRecipient"),
    authorName: pick("authorName"),
    authorTitle: pick("authorTitle"),
    firmOrOrg: pick("firmOrOrg"),
    recipientName: pick("recipientName"),
    recipientAddress: pick("recipientAddress", 400),
    deliveryMethod: pick("deliveryMethod"),
    documentDate: pick("documentDate", 40),
    customInstructions: pick("customInstructions", 2000),
  };
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const all = await listDraftsByMatter(id);
  const drafts =
    guard.user.role === "client"
      ? all.filter((d) => isDeliveredToClient(d, guard.user.id))
      : all;

  return NextResponse.json({ drafts });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const body = await req.json().catch(() => ({}));
  if (!isLegalDraftTaskType(body.taskType)) {
    return NextResponse.json(
      { error: "Unsupported or missing legal draft taskType." },
      { status: 400 }
    );
  }

  const workspace = await getMatterWorkspaceForUser(id, guard.user);
  if (!workspace) {
    return NextResponse.json({ error: "Matter not found" }, { status: 404 });
  }

  const roleError = await requireRole(guard.user, ["attorney", "staff", "admin"]);
  if (roleError) return roleError;

  // The memo is counsel's own work product and is never shared.
  const requestedVisibility =
    body.visibility === "shared" && body.taskType !== "attorney_case_memo"
      ? "shared"
      : "attorney_only";

  try {
    const draft = await generateLegalDraft({
      workspace,
      taskType: body.taskType,
      userRole: guard.user.role,
      userId: guard.user.id,
      authorName: guard.user.fullName,
      title: typeof body.title === "string" ? body.title.slice(0, 240) : undefined,
      formatStyle: isLegalDraftFormatStyle(body.formatStyle)
        ? body.formatStyle
        : undefined,
      metadata: sanitizeMetadataInput(body.metadata),
      customInstructions:
        typeof body.customInstructions === "string"
          ? body.customInstructions.trim().slice(0, 2000)
          : undefined,
      visibility: requestedVisibility,
    });

    await upsertDraft(draft);
    const review = REVIEW_FOR[draft.taskType];
    if (review) {
      await openWorkItem({
        matterId: id,
        ...review,
        status: "awaiting_attorney",
        refType: "draft",
        refId: draft.id,
        createdByUserId: guard.user.id,
      });
    }
    if (draft.taskType === "draft_complaint" && !guard.matter.courtName) {
      await openWorkItem({
        matterId: id,
        kind: "confirm_venue",
        title: "Confirm venue",
        detail: `${suggestVenue(workspace).text} This is a suggestion and needs your sign-off.`,
        status: "awaiting_attorney",
      });
    }

    const spec = LEGAL_TASK_CATALOG[draft.taskType];
    await addAuditEvent(
      id,
      guard.user.role === "client" ? "client" : "attorney",
      "LEGAL_DRAFT_GENERATED",
      `${guard.user.fullName} drafted a ${spec.label} (${draft.providerUsed}).`
    );
    await logAdminCrossAccess({
      user: guard.user,
      matter: guard.matter,
      eventType: "ADMIN_DRAFT_GENERATED",
      detail: `Generated ${spec.label} draft for matter "${guard.matter.title}".`,
    });

    return NextResponse.json(
      {
        draft,
        workspace: await getMatterWorkspaceForUser(id, guard.user),
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        error: publicErrorMessage(
          err,
          "The legal draft could not be generated. Please try again.",
          "matters/drafts"
        ),
      },
      { status: 500 }
    );
  }
}
