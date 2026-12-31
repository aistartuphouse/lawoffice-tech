"use client";

export interface ClientUploadItem {
  file: File;
  relativePath: string;
}

export interface UploadConfigResponse {
  mode: "gcs" | "multipart";
  vercelRuntime?: boolean;
  limits: {
    maxFiles: number;
    maxFileBytes: number;
    maxTotalBytes: number;
  };
}

// Safely below Vercel's 4.5 MB serverless request payload limit (with FormData overhead).
const DIRECT_MULTIPART_THRESHOLD_BYTES = 3 * 1024 * 1024;
const FINALIZE_BATCH_SIZE = 15;
const MB = 1024 * 1024;

async function fetchUploadConfig(
  matterId: string
): Promise<
  | { ok: true; config: UploadConfigResponse }
  | { ok: false; status: number; error: string }
> {
  try {
    const res = await fetch(`/api/matters/${matterId}/upload`, {
      method: "GET",
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as Partial<UploadConfigResponse> & {
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.error || `Could not check upload configuration (HTTP ${res.status}).`,
      };
    }
    if (data.mode !== "gcs" && data.mode !== "multipart") {
      return {
        ok: false,
        status: 500,
        error: "Invalid upload configuration returned by server.",
      };
    }
    return { ok: true, config: data as UploadConfigResponse };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "Network error while checking upload configuration.",
    };
  }
}

/** Which file is on its way, when files go one at a time, and when they are all being stored. */
export type UploadStep = { phase: "sending"; index: number } | { phase: "saving" };

export async function uploadMatterFiles(
  matterId: string,
  items: ClientUploadItem[],
  onProgress?: (label: string) => void,
  /** The file this upload is a newer version of. */
  replaces?: string,
  onStep?: (step: UploadStep) => void,
  /** The request these files answer. */
  requestKey?: string
): Promise<Response> {
  const totalBytes = items.reduce((sum, item) => sum + item.file.size, 0);

  if (totalBytes > DIRECT_MULTIPART_THRESHOLD_BYTES) {
    const cfgRes = await fetchUploadConfig(matterId);
    if (!cfgRes.ok) {
      return new Response(JSON.stringify({ error: cfgRes.error }), {
        status: cfgRes.status,
        headers: { "Content-Type": "application/json" },
      });
    }
    const config = cfgRes.config;

    if (config.mode !== "gcs") {
      if (config.vercelRuntime) {
        return new Response(
          JSON.stringify({
            error:
              "These files are too large to upload right now. Try one smaller file at a time, or use Contact at the bottom of the page.",
          }),
          { status: 413, headers: { "Content-Type": "application/json" } }
        );
      }
      // Local Node server without GCS configured: fall through to FormData upload.
    } else {
      const { limits } = config;
      if (items.length > limits.maxFiles) {
        return new Response(
          JSON.stringify({ error: `Upload at most ${limits.maxFiles} files at a time.` }),
          { status: 413, headers: { "Content-Type": "application/json" } }
        );
      }
      for (const item of items) {
        if (item.file.size > limits.maxFileBytes) {
          return new Response(
            JSON.stringify({
              error: `"${item.file.name}" is larger than the ${limits.maxFileBytes / MB} MB per-file limit.`,
            }),
            { status: 413, headers: { "Content-Type": "application/json" } }
          );
        }
      }
      if (totalBytes > limits.maxTotalBytes) {
        return new Response(
          JSON.stringify({
            error: `This upload is too large. Send at most ${limits.maxTotalBytes / MB} MB at a time.`,
          }),
          { status: 413, headers: { "Content-Type": "application/json" } }
        );
      }

      const stagedFiles: Array<{
        pathname: string;
        filename: string;
        relativePath: string;
        mimeType: string;
      }> = [];

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        onProgress?.(`Uploading ${i + 1} of ${items.length}: ${item.file.name}`);
        onStep?.({ phase: "sending", index: i });
        const contentType = item.file.type || "application/octet-stream";

        const signRes = await fetch(`/api/matters/${matterId}/storage-upload`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            filename: item.file.name,
            contentType,
            sizeBytes: item.file.size,
          }),
        });
        const signData = (await signRes.json().catch(() => ({}))) as {
          signedUrl?: string;
          pathname?: string;
          contentType?: string;
          error?: string;
        };
        if (!signRes.ok || !signData.signedUrl || !signData.pathname) {
          return new Response(
            JSON.stringify({
              error: signData.error || `Could not authorize upload for "${item.file.name}".`,
            }),
            { status: signRes.status || 500, headers: { "Content-Type": "application/json" } }
          );
        }

        let putRes: Response;
        try {
          putRes = await fetch(signData.signedUrl, {
            method: "PUT",
            headers: {
              "Content-Type": signData.contentType || contentType,
            },
            body: item.file,
          });
        } catch {
          return new Response(
            JSON.stringify({
              error: `Direct upload to Google Cloud Storage failed for "${item.file.name}". Check your GCS bucket CORS configuration.`,
            }),
            { status: 502, headers: { "Content-Type": "application/json" } }
          );
        }

        if (!putRes.ok) {
          return new Response(
            JSON.stringify({
              error: `Cloud storage rejected "${item.file.name}" (HTTP ${putRes.status}).`,
            }),
            { status: putRes.status, headers: { "Content-Type": "application/json" } }
          );
        }

        stagedFiles.push({
          pathname: signData.pathname,
          filename: item.file.name,
          relativePath: item.relativePath,
          mimeType: signData.contentType || contentType,
        });
      }

      // Finalize staged objects in small batches so large multi-file folders stay well under timeout.
      let lastRes: Response | null = null;
      for (let start = 0; start < stagedFiles.length; start += FINALIZE_BATCH_SIZE) {
        const batch = stagedFiles.slice(start, start + FINALIZE_BATCH_SIZE);
        const isLast = start + FINALIZE_BATCH_SIZE >= stagedFiles.length;
        onProgress?.("Organizing your files…");
        onStep?.({ phase: "saving" });
        lastRes = await fetch(`/api/matters/${matterId}/upload`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stagedFiles: batch,
            skipAnalysis: !isLast,
            totalFiles: stagedFiles.length,
            replaces,
            requestKey,
          }),
        });
        if (!lastRes.ok) {
          return lastRes;
        }
      }
      return lastRes!;
    }
  }

  const fd = new FormData();
  for (const item of items) {
    fd.append("files", item.file);
    fd.append("paths", item.relativePath);
  }
  if (replaces) fd.append("replaces", replaces);
  if (requestKey) fd.append("requestKey", requestKey);
  return fetch(`/api/matters/${matterId}/upload`, {
    method: "POST",
    body: fd,
  });
}
