import { NextResponse } from "next/server";
import { logAdminCrossAccess, requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatterWorkspaceForUser,
  listDraftsByMatter,
  upsertDraft,
} from "@/lib/domain/db";
import type { LegalDraftMetadata } from "@/lib/domain/types";
import {
  isLegalDraftFormatStyle,
  isLegalDraftTaskType,
} from "@/lib/domain/validation";
import { publicErrorMessage } from "@/lib/errors";
import { generateLegalDraft } from "@/lib/drafting/generator";
import {
  isClientSelfHelpTask,
  LEGAL_TASK_CATALOG,
} from "@/lib/drafting/task-catalog";

export const maxDuration = 300;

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

  const isStaff =
    guard.user.role === "attorney" ||
    guard.user.role === "staff" ||
    guard.user.role === "admin";
  const all = await listDraftsByMatter(id);
  const drafts = isStaff
    ? all
    : all.filter((d) => d.visibility !== "attorney_only");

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

  const isStaff =
    guard.user.role === "attorney" ||
    guard.user.role === "staff" ||
    guard.user.role === "admin";

  if (!isStaff && !isClientSelfHelpTask(body.taskType)) {
    return NextResponse.json(
      {
        error:
          "This document type can only be drafted by your attorney. Clients may generate self-help templates such as demand letters, agreements, or wills.",
      },
      { status: 403 }
    );
  }

  const requestedVisibility =
    isStaff && body.visibility === "attorney_only" ? "attorney_only" : "shared";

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
