import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Storage, StorageOptions } from "@google-cloud/storage";
import { getDataDir } from "./db-client";

export const GCS_URI_PREFIX = "gcs://";

let cachedGcsClient: Storage | null = null;
let cachedGcsKey: string | null = null;

export function isGcsStorageEnabled(): boolean {
  // Explicit JA_DB_PATH keeps tests isolated on local disk even if GCS_BUCKET_NAME is set.
  if (process.env.JA_DB_PATH?.trim()) {
    return false;
  }
  return Boolean(process.env.GCS_BUCKET_NAME?.trim());
}

export function getGcsBucketName(): string {
  return process.env.GCS_BUCKET_NAME?.trim() || "";
}

export function resolveWorkloadIdentityAudience(): string | undefined {
  const explicit = process.env.GCS_WORKLOAD_IDENTITY_AUDIENCE?.trim();
  if (explicit) {
    return explicit.startsWith("//")
      ? explicit
      : explicit.replace(/^https?:\/\//, "//");
  }

  const parts = [
    {
      name: "GCP_PROJECT_NUMBER",
      value:
        process.env.GCP_PROJECT_NUMBER?.trim() ||
        process.env.GCS_PROJECT_NUMBER?.trim(),
    },
    {
      name: "GCP_WORKLOAD_IDENTITY_POOL_ID",
      value:
        process.env.GCP_WORKLOAD_IDENTITY_POOL_ID?.trim() ||
        process.env.GCS_WORKLOAD_IDENTITY_POOL_ID?.trim(),
    },
    {
      name: "GCP_WORKLOAD_IDENTITY_PROVIDER_ID",
      value:
        process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID?.trim() ||
        process.env.GCS_WORKLOAD_IDENTITY_PROVIDER_ID?.trim(),
    },
  ];

  const presentCount = parts.filter((p) => Boolean(p.value)).length;
  if (presentCount > 0 && presentCount < parts.length) {
    const missing = parts.filter((p) => !p.value).map((p) => p.name);
    throw new Error(
      `Incomplete GCP Workload Identity Federation configuration (missing: ${missing.join(", ")}).`
    );
  }
  if (presentCount === parts.length) {
    return `//iam.googleapis.com/projects/${parts[0].value}/locations/global/workloadIdentityPools/${parts[1].value}/providers/${parts[2].value}`;
  }
  return undefined;
}

export function resolveGcsServiceAccountEmail(): string | undefined {
  const email =
    process.env.GCS_CLIENT_EMAIL?.trim() ||
    process.env.GCP_SERVICE_ACCOUNT_EMAIL?.trim();
  if (!email) return undefined;
  if (/[/\\?#: \t\r\n]/.test(email)) {
    throw new Error("Invalid GCS service account email.");
  }
  return email;
}

export async function resolveGcsStorageOptions(): Promise<StorageOptions> {
  const projectId =
    process.env.GCS_PROJECT_ID?.trim() ||
    process.env.GCP_PROJECT_ID?.trim() ||
    undefined;

  const rawJson = process.env.GCS_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    let parsedText = rawJson;
    if (!rawJson.startsWith("{")) {
      try {
        const decoded = Buffer.from(rawJson, "base64").toString("utf8").trim();
        if (decoded.startsWith("{")) {
          parsedText = decoded;
        }
      } catch {
        // fall through to JSON.parse for a clear syntax error
      }
    }
    const creds = JSON.parse(parsedText) as {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    return {
      projectId: creds.project_id || projectId,
      credentials: {
        client_email: creds.client_email,
        private_key: creds.private_key?.replace(/\\n/g, "\n"),
      },
    };
  }

  const clientEmail = resolveGcsServiceAccountEmail();
  const privateKey = process.env.GCS_PRIVATE_KEY?.trim();

  if (clientEmail && privateKey) {
    return {
      projectId,
      credentials: {
        client_email: clientEmail,
        private_key: privateKey.replace(/\\n/g, "\n"),
      },
    };
  }

  // Keyless Workload Identity Federation using Vercel OIDC tokens + IAM signBlob
  const wifAudience = resolveWorkloadIdentityAudience();
  if (wifAudience) {
    if (!clientEmail) {
      throw new Error(
        "GCS_CLIENT_EMAIL (or GCP_SERVICE_ACCOUNT_EMAIL) is required with Workload Identity Federation."
      );
    }
    const { ExternalAccountClient } = await import("google-auth-library");
    const { getVercelOidcToken } = await import("@vercel/oidc");

    const authClient = ExternalAccountClient.fromJSON({
      type: "external_account",
      audience: wifAudience,
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
      token_url: "https://sts.googleapis.com/v1/token",
      service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${clientEmail}:generateAccessToken`,
      subject_token_supplier: {
        getSubjectToken: async () => {
          const oidcAudience = process.env.GCS_OIDC_AUDIENCE?.trim();
          return oidcAudience
            ? getVercelOidcToken({ audience: oidcAudience })
            : getVercelOidcToken();
        },
      },
    });

    if (!authClient) {
      throw new Error("Could not initialize GCP Workload Identity auth client.");
    }

    return {
      ...(projectId ? { projectId } : {}),
      authClient,
    };
  }

  if (
    process.env.VERCEL === "1" &&
    !process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()
  ) {
    throw new Error(
      "Google Cloud Storage credentials are not configured on Vercel. Set GCS_CLIENT_EMAIL and GCP_PROJECT_NUMBER, GCP_WORKLOAD_IDENTITY_POOL_ID, GCP_WORKLOAD_IDENTITY_PROVIDER_ID (or GCS_WORKLOAD_IDENTITY_AUDIENCE)."
    );
  }

  // Fallback to Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS / gcloud ADC)
  return projectId ? { projectId } : {};
}

async function getGcsBucket() {
  const bucketName = getGcsBucketName();
  const cacheKey = [
    bucketName,
    process.env.GCS_SERVICE_ACCOUNT_JSON || "",
    process.env.GCS_CLIENT_EMAIL || process.env.GCP_SERVICE_ACCOUNT_EMAIL || "",
    process.env.GCS_PRIVATE_KEY ? "pk" : "",
    resolveWorkloadIdentityAudience() || "",
    process.env.GCS_OIDC_AUDIENCE || "",
    process.env.GCS_PROJECT_ID || process.env.GCP_PROJECT_ID || "",
  ].join(":");

  if (!cachedGcsClient || cachedGcsKey !== cacheKey) {
    const { Storage } = await import("@google-cloud/storage");
    cachedGcsClient = new Storage(await resolveGcsStorageOptions());
    cachedGcsKey = cacheKey;
  }

  return cachedGcsClient.bucket(bucketName);
}

export function resetGcsClientForTests(): void {
  cachedGcsClient = null;
  cachedGcsKey = null;
}

export function getOriginalsDir(matterId: string): string {
  const dir = path.join(getDataDir(), "originals", matterId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getWorkingDir(matterId: string): string {
  const dir = path.join(getDataDir(), "working", matterId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getUploadsDir(matterId: string): string {
  return getWorkingDir(matterId);
}

function normalizeGcsPathname(storagePath: string): string | null {
  if (!storagePath.startsWith(GCS_URI_PREFIX)) return null;
  const raw = storagePath.slice(GCS_URI_PREFIX.length).replace(/^\/+/, "");
  const normalized = path.posix.normalize(raw);
  if (
    !normalized ||
    normalized === "." ||
    normalized.startsWith("..") ||
    normalized.includes("/../")
  ) {
    return null;
  }
  return normalized;
}

export function isStagedGcsPathnameAllowed(
  rawPathname: string,
  matterId: string
): boolean {
  const cleaned = rawPathname.replace(/^\/+/, "");
  const normalized = path.posix.normalize(cleaned);
  if (
    !normalized ||
    normalized === "." ||
    normalized.startsWith("..") ||
    normalized.includes("/../")
  ) {
    return false;
  }
  return normalized.startsWith(`staged/${matterId}/`);
}

export async function createGcsSignedUploadUrl(params: {
  matterId: string;
  pathname: string;
  contentType: string;
  expiresInMs?: number;
}): Promise<{ signedUrl: string; pathname: string; contentType: string }> {
  const { matterId, pathname, contentType, expiresInMs = 15 * 60 * 1000 } = params;
  if (!isGcsStorageEnabled()) {
    throw new Error("Google Cloud Storage is not enabled on this server.");
  }
  const normalized = path.posix.normalize(pathname.replace(/^\/+/, ""));
  if (!isStagedGcsPathnameAllowed(normalized, matterId)) {
    throw new Error("Invalid upload destination path.");
  }

  const effectiveType = contentType.trim() || "application/octet-stream";
  const bucket = await getGcsBucket();
  const [signedUrl] = await bucket.file(normalized).getSignedUrl({
    version: "v4",
    action: "write",
    expires: Date.now() + expiresInMs,
    contentType: effectiveType,
  });

  return {
    signedUrl,
    pathname: normalized,
    contentType: effectiveType,
  };
}

export async function deleteGcsPathnames(pathnames: string[]): Promise<void> {
  if (!isGcsStorageEnabled() || pathnames.length === 0) return;
  try {
    const bucket = await getGcsBucket();
    await Promise.all(
      pathnames.map((p) =>
        bucket
          .file(p.replace(/^\/+/, ""))
          .delete({ ignoreNotFound: true })
          .catch(() => undefined)
      )
    );
  } catch {
    // ignore cleanup failures on temporary staged objects
  }
}

export function sanitizeStoredFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "document";
}

/**
 * Streams a staged GCS object to compute its SHA-256 and byte length, then uses
 * server-side GCS `copy()` to archive the immutable original and working copy
 * without re-uploading large payloads through the serverless function.
 */
export async function promoteStagedGcsObject(params: {
  matterId: string;
  stagedPathname: string;
  filename: string;
  mimeType: string;
}): Promise<{
  originalPath: string;
  storagePath: string;
  sha256: string;
  sizeBytes: number;
} | null> {
  const { matterId, stagedPathname, filename, mimeType } = params;
  if (!isGcsStorageEnabled() || !isStagedGcsPathnameAllowed(stagedPathname, matterId)) {
    return null;
  }

  const normalizedStaged = path.posix.normalize(stagedPathname.replace(/^\/+/, ""));
  const contentType = mimeType || "application/octet-stream";
  const bucket = await getGcsBucket();
  const stagedFile = bucket.file(normalizedStaged);

  const [exists] = await stagedFile.exists();
  if (!exists) {
    return null;
  }

  const hash = crypto.createHash("sha256");
  let sizeBytes = 0;
  await new Promise<void>((resolve, reject) => {
    const stream = stagedFile.createReadStream();
    stream.on("data", (chunk: Buffer | string) => {
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      hash.update(buf);
      sizeBytes += buf.byteLength;
    });
    stream.on("end", resolve);
    stream.on("error", reject);
  });

  const sha256 = hash.digest("hex");
  const storedName = `${sha256.slice(0, 12)}_${sanitizeStoredFilename(filename)}`;
  const originalKey = `originals/${matterId}/${storedName}`;
  const workingKey = `working/${matterId}/${storedName}`;

  const originalFile = bucket.file(originalKey);
  const workingFile = bucket.file(workingKey);

  const [originalExists] = await originalFile.exists();
  if (!originalExists) {
    await stagedFile.copy(originalFile, { contentType });
  }
  await stagedFile.copy(workingFile, { contentType });

  return {
    originalPath: `${GCS_URI_PREFIX}${originalKey}`,
    storagePath: `${GCS_URI_PREFIX}${workingKey}`,
    sha256,
    sizeBytes,
  };
}

export function isStoredPathAllowed(
  targetPath: string,
  matterId?: string
): boolean {
  if (!targetPath) return false;
  if (targetPath.startsWith(GCS_URI_PREFIX)) {
    const pathname = normalizeGcsPathname(targetPath);
    if (!pathname) return false;
    if (matterId) {
      return (
        pathname.startsWith(`originals/${matterId}/`) ||
        pathname.startsWith(`working/${matterId}/`)
      );
    }
    return pathname.startsWith("originals/") || pathname.startsWith("working/");
  }

  const resolvedDataDir = path.resolve(getDataDir());
  const resolvedFile = path.resolve(targetPath);
  return resolvedFile.startsWith(resolvedDataDir + path.sep);
}

export async function storeOriginalAndWorkingCopy(params: {
  matterId: string;
  storedName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<{ originalPath: string; storagePath: string }> {
  const { matterId, storedName, mimeType, buffer } = params;

  if (isGcsStorageEnabled()) {
    const contentType = mimeType || "application/octet-stream";
    const originalKey = `originals/${matterId}/${storedName}`;
    const workingKey = `working/${matterId}/${storedName}`;
    const bucket = await getGcsBucket();

    const originalFile = bucket.file(originalKey);
    const [originalExists] = await originalFile.exists();
    if (!originalExists) {
      await originalFile.save(buffer, {
        resumable: false,
        metadata: { contentType },
      });
    }

    await bucket.file(workingKey).save(buffer, {
      resumable: false,
      metadata: { contentType },
    });

    return {
      originalPath: `${GCS_URI_PREFIX}${originalKey}`,
      storagePath: `${GCS_URI_PREFIX}${workingKey}`,
    };
  }

  const originalPath = path.join(getOriginalsDir(matterId), storedName);
  if (!fs.existsSync(originalPath)) {
    fs.writeFileSync(originalPath, buffer);
  }

  const storagePath = path.join(getWorkingDir(matterId), storedName);
  fs.writeFileSync(storagePath, buffer);
  return { originalPath, storagePath };
}

export async function readStoredDocumentBytes(
  targetPath: string,
  matterId?: string
): Promise<Buffer | null> {
  if (!isStoredPathAllowed(targetPath, matterId)) {
    return null;
  }

  if (targetPath.startsWith(GCS_URI_PREFIX)) {
    const pathname = normalizeGcsPathname(targetPath);
    if (!pathname) return null;
    if (!isGcsStorageEnabled()) return null;
    try {
      const bucket = await getGcsBucket();
      const [bytes] = await bucket.file(pathname).download();
      return Buffer.from(bytes);
    } catch {
      return null;
    }
  }

  const resolved = path.resolve(targetPath);
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return fs.readFileSync(resolved);
}

function cleanupLocalDirectory(dir: string) {
  if (!fs.existsSync(dir)) return;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isFile()) {
        try {
          fs.chmodSync(full, 0o666);
        } catch {
          // ignore permission cleanup errors
        }
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    // ignore filesystem cleanup errors
  }
}

export async function deleteMatterFiles(matterId: string): Promise<void> {
  cleanupLocalDirectory(path.join(getDataDir(), "originals", matterId));
  cleanupLocalDirectory(path.join(getDataDir(), "working", matterId));
  cleanupLocalDirectory(path.join(getDataDir(), "uploads", matterId));

  if (isGcsStorageEnabled()) {
    try {
      const bucket = await getGcsBucket();
      await Promise.all([
        bucket.deleteFiles({ prefix: `originals/${matterId}/`, force: true }),
        bucket.deleteFiles({ prefix: `working/${matterId}/`, force: true }),
        bucket.deleteFiles({ prefix: `staged/${matterId}/`, force: true }),
      ]);
    } catch {
      // ignore GCS cleanup errors during matter deletion
    }
  }
}
