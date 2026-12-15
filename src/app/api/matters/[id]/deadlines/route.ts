import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  addAuditEvent,
  getMatterWorkspaceForUser,
  insertDeadline,
} from "@/lib/domain/db";
import type { DeadlineEntryType, MatterDeadline } from "@/lib/domain/types";
import {
  isDeadlineEntryType,
  isDeadlineKind,
  isDeadlinePriority,
  isIsoDateString,
} from "@/lib/domain/validation";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  const body = await req.json().catch(() => ({}));
  const title = String(body.title || "").trim().slice(0, 200);
  const dueDate = String(body.dueDate || "").trim();
  const kind = isDeadlineKind(body.kind) ? body.kind : "custom";
  const priority = isDeadlinePriority(body.priority) ? body.priority : "normal";
  const description = body.description
    ? String(body.description).trim().slice(0, 1000)
    : undefined;

  if (!title) {
    return NextResponse.json(
      { error: "Deadline title is required." },
      { status: 400 }
    );
  }
  if (!isIsoDateString(dueDate)) {
    return NextResponse.json(
      { error: "Valid dueDate (YYYY-MM-DD) is required." },
      { status: 400 }
    );
  }

  const isClient = guard.user.role === "client";
  const requestedType = isDeadlineEntryType(body.entryType)
    ? body.entryType
    : undefined;

  let entryType: DeadlineEntryType;
  if (isClient) {
    if (requestedType === "official") {
      return NextResponse.json(
        {
          error:
            "Clients can add personal deadlines or suggest deadlines for attorney review.",
        },
        { status: 403 }
      );
    }
    entryType =
      requestedType === "client_suggestion" ? "client_suggestion" : "client_personal";
  } else {
    entryType = requestedType === "client_personal" ? "client_personal" : "official";
  }

  const deadline: MatterDeadline = {
    id: crypto.randomUUID(),
    matterId: id,
    title,
    dueDate,
    kind,
    priority,
    description,
    completed: false,
    source: "user",
    entryType,
    suggestionStatus:
      entryType === "client_suggestion" ? "pending_review" : undefined,
    createdByUserId: guard.user.id,
    createdAt: new Date().toISOString(),
  };

  await insertDeadline(deadline);
  await addAuditEvent(
    id,
    isClient ? "client" : "attorney",
    entryType === "client_suggestion" ? "DEADLINE_SUGGESTED" : "DEADLINE_ADDED",
    entryType === "client_suggestion"
      ? `${guard.user.fullName} suggested deadline "${title}" for ${dueDate}.`
      : `${guard.user.fullName} added ${
          entryType === "client_personal" ? "personal " : ""
        }deadline "${title}" for ${dueDate}.`
  );

  return NextResponse.json(
    {
      deadline,
      workspace: await getMatterWorkspaceForUser(id, guard.user),
    },
    { status: 201 }
  );
}
