import { NextResponse } from "next/server";
import {
  CASE_RELATIONSHIPS,
  CASE_SORTS,
  CASE_STATUS_LABEL,
  type CaseStatus,
} from "@/lib/admin/directory";
import { choiceParam, pageParams } from "@/lib/admin/query-params";
import { requireApiUser, requireRole } from "@/lib/auth/api-guard";
import { getUserById } from "@/lib/auth/auth";
import { listUserCases } from "@/lib/domain/admin-users";

/**
 * The cases one user owns or was given access to. `relationship=none` lists
 * the cases they are not part of, for assigning them to one.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ userId: string }> }
) {
  const { userId } = await context.params;
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const roleError = await requireRole(auth.user, ["admin"]);
  if (roleError) return roleError;

  const params = new URL(req.url).searchParams;
  const status = choiceParam(
    params,
    "status",
    Object.keys(CASE_STATUS_LABEL) as CaseStatus[]
  );
  const relationship = choiceParam(params, "relationship", [
    ...CASE_RELATIONSHIPS,
    "none" as const,
  ]);
  const sort = choiceParam(params, "sort", CASE_SORTS);
  if (status === null || relationship === null || sort === null) {
    return NextResponse.json({ error: "Unknown filter." }, { status: 400 });
  }
  if (!(await getUserById(userId))) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }
  return NextResponse.json(
    await listUserCases(userId, { ...pageParams(params), status, relationship, sort })
  );
}
