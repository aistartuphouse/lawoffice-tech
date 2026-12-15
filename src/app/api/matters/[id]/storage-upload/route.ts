import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireMatterAccess } from "@/lib/auth/api-guard";
import {
  createGcsSignedUploadUrl,
  isGcsStorageEnabled,
  sanitizeStoredFilename,
} from "@/lib/domain/storage";

const MB = 1024 * 1024;

function readMaxFileBytes(): number {
  const n = Number.parseInt(process.env.UPLOAD_MAX_FILE_MB?.trim() || "", 10);
  const mb = Number.isFinite(n) && n > 0 ? n : 50;
  return mb * MB;
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!isGcsStorageEnabled()) {
    return NextResponse.json(
      { error: "Direct cloud storage upload is not enabled on this server." },
      { status: 400 }
    );
  }

  const guard = await requireMatterAccess(id);
  if (guard.error) return guard.error;

  let body: {
    filename?: unknown;
    contentType?: unknown;
    sizeBytes?: unknown;
  };
  try {
    body = (await req.json()) as {
      filename?: unknown;
      contentType?: unknown;
      sizeBytes?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const filename =
    typeof body.filename === "string" && body.filename.trim()
      ? body.filename.trim()
      : "document";
  const contentType =
    typeof body.contentType === "string" && body.contentType.trim()
      ? body.contentType.trim()
      : "application/octet-stream";

  const maxFileBytes = readMaxFileBytes();
  if (typeof body.sizeBytes === "number") {
    if (!Number.isFinite(body.sizeBytes) || body.sizeBytes < 0) {
      return NextResponse.json({ error: "Invalid file size." }, { status: 400 });
    }
    if (body.sizeBytes > maxFileBytes) {
      return NextResponse.json(
        {
          error: `"${filename}" is larger than the ${maxFileBytes / MB} MB per-file limit.`,
        },
        { status: 413 }
      );
    }
  }

  const pathname = `staged/${id}/${crypto.randomUUID()}_${sanitizeStoredFilename(filename)}`;

  try {
    const signed = await createGcsSignedUploadUrl({
      matterId: id,
      pathname,
      contentType,
    });
    return NextResponse.json(signed);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Could not authorize cloud storage upload.",
      },
      { status: 500 }
    );
  }
}
