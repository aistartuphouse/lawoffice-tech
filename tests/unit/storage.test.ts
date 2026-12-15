import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { BaseExternalAccountClient, GoogleAuth } from "google-auth-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gcsStore = new Map<
  string,
  { buffer: Buffer; contentType: string }
>();

const mockGetVercelOidcToken = vi.fn(async () => "mock.vercel.oidc.jwt");

vi.mock("@vercel/oidc", () => ({
  getVercelOidcToken: mockGetVercelOidcToken,
}));

vi.mock("@google-cloud/storage", () => {
  class MockFile {
    constructor(private readonly key: string) {}

    async exists(): Promise<[boolean]> {
      return [gcsStore.has(this.key)];
    }

    async save(
      data: Buffer | string,
      options?: { metadata?: { contentType?: string } }
    ): Promise<void> {
      const buf = typeof data === "string" ? Buffer.from(data, "utf8") : Buffer.from(data);
      gcsStore.set(this.key, {
        buffer: buf,
        contentType: options?.metadata?.contentType || "application/octet-stream",
      });
    }

    async copy(
      destination: MockFile,
      options?: { contentType?: string }
    ): Promise<void> {
      const src = gcsStore.get(this.key);
      if (!src) throw new Error("Source GCS object not found");
      gcsStore.set(destination.key, {
        buffer: Buffer.from(src.buffer),
        contentType: options?.contentType || src.contentType,
      });
    }

    createReadStream(): Readable {
      const src = gcsStore.get(this.key);
      if (!src) {
        return new Readable({
          read() {
            this.destroy(new Error("GCS object not found"));
          },
        });
      }
      return Readable.from([src.buffer]);
    }

    async download(): Promise<[Buffer]> {
      const src = gcsStore.get(this.key);
      if (!src) throw new Error("GCS object not found");
      return [Buffer.from(src.buffer)];
    }

    async delete(): Promise<void> {
      gcsStore.delete(this.key);
    }

    async getSignedUrl(config: {
      version: string;
      action: string;
      expires: number;
      contentType?: string;
    }): Promise<[string]> {
      const ct = encodeURIComponent(config.contentType || "application/octet-stream");
      return [
        `https://storage.googleapis.com/mock-bucket/${this.key}?X-Goog-Algorithm=GOOG4-RSA-SHA256&action=${config.action}&contentType=${ct}`,
      ];
    }
  }

  class MockBucket {
    file(key: string): MockFile {
      return new MockFile(key);
    }

    async deleteFiles(options?: { prefix?: string }): Promise<void> {
      const prefix = options?.prefix || "";
      for (const k of Array.from(gcsStore.keys())) {
        if (k.startsWith(prefix)) {
          gcsStore.delete(k);
        }
      }
    }
  }

  class MockStorage {
    bucket(): MockBucket {
      return new MockBucket();
    }
  }

  return { Storage: MockStorage };
});

import {
  createGcsSignedUploadUrl,
  deleteMatterFiles,
  isGcsStorageEnabled,
  isStagedGcsPathnameAllowed,
  isStoredPathAllowed,
  promoteStagedGcsObject,
  readStoredDocumentBytes,
  resetGcsClientForTests,
  resolveGcsStorageOptions,
  resolveWorkloadIdentityAudience,
  storeOriginalAndWorkingCopy,
} from "@/lib/domain/storage";

describe("Object Storage Abstraction (Google Cloud Storage & Local Fallback)", () => {
  let tmpDir: string;
  const savedEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    gcsStore.clear();
    mockGetVercelOidcToken.mockClear();
    resetGcsClientForTests();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ja-storage-"));
    for (const k of [
      "DATA_DIR",
      "JA_DB_PATH",
      "GCS_BUCKET_NAME",
      "GCS_PROJECT_ID",
      "GCP_PROJECT_ID",
      "GCS_CLIENT_EMAIL",
      "GCP_SERVICE_ACCOUNT_EMAIL",
      "GCS_PRIVATE_KEY",
      "GCS_SERVICE_ACCOUNT_JSON",
      "GCS_WORKLOAD_IDENTITY_AUDIENCE",
      "GCP_PROJECT_NUMBER",
      "GCS_PROJECT_NUMBER",
      "GCP_WORKLOAD_IDENTITY_POOL_ID",
      "GCS_WORKLOAD_IDENTITY_POOL_ID",
      "GCP_WORKLOAD_IDENTITY_PROVIDER_ID",
      "GCS_WORKLOAD_IDENTITY_PROVIDER_ID",
      "GCS_OIDC_AUDIENCE",
      "VERCEL",
      "GOOGLE_APPLICATION_CREDENTIALS",
    ]) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    process.env.DATA_DIR = tmpDir;
  });

  afterEach(() => {
    resetGcsClientForTests();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("enforces matter scoping and prevents path traversal in stored path validation", () => {
    expect(isStoredPathAllowed("gcs://originals/m-1/doc.pdf", "m-1")).toBe(true);
    expect(isStoredPathAllowed("gcs://working/m-1/doc.pdf", "m-1")).toBe(true);
    expect(isStoredPathAllowed("gcs://originals/m-2/doc.pdf", "m-1")).toBe(false);
    expect(isStoredPathAllowed("gcs://originals/m-1/../m-2/doc.pdf", "m-1")).toBe(false);
    expect(isStoredPathAllowed("gcs://secrets/m-1/doc.pdf", "m-1")).toBe(false);

    const safeLocal = path.join(tmpDir, "originals", "m-1", "doc.pdf");
    const outsideLocal = path.join(tmpDir, "..", "outside.pdf");
    expect(isStoredPathAllowed(safeLocal, "m-1")).toBe(true);
    expect(isStoredPathAllowed(outsideLocal, "m-1")).toBe(false);

    expect(isStagedGcsPathnameAllowed("staged/m-1/uuid_file.pdf", "m-1")).toBe(true);
    expect(isStagedGcsPathnameAllowed("staged/m-2/uuid_file.pdf", "m-1")).toBe(false);
    expect(isStagedGcsPathnameAllowed("staged/m-1/../m-2/file.pdf", "m-1")).toBe(false);
    expect(isStagedGcsPathnameAllowed("originals/m-1/file.pdf", "m-1")).toBe(false);
  });

  it("keeps tests isolated on local disk when JA_DB_PATH is set and resolves static GCS credentials", async () => {
    process.env.GCS_BUCKET_NAME = "ja-evidence-bucket";
    expect(isGcsStorageEnabled()).toBe(true);

    process.env.GCS_PROJECT_ID = "ja-proj";
    process.env.GCS_CLIENT_EMAIL = "svc@ja-proj.iam.gserviceaccount.com";
    process.env.GCS_PRIVATE_KEY = "line1\\nline2";
    expect(await resolveGcsStorageOptions()).toEqual({
      projectId: "ja-proj",
      credentials: {
        client_email: "svc@ja-proj.iam.gserviceaccount.com",
        private_key: "line1\nline2",
      },
    });

    const jsonCreds = JSON.stringify({
      project_id: "json-proj",
      client_email: "json@json-proj.iam.gserviceaccount.com",
      private_key: "k1\\nk2",
    });
    process.env.GCS_SERVICE_ACCOUNT_JSON = Buffer.from(jsonCreds, "utf8").toString("base64");
    expect(await resolveGcsStorageOptions()).toEqual({
      projectId: "json-proj",
      credentials: {
        client_email: "json@json-proj.iam.gserviceaccount.com",
        private_key: "k1\nk2",
      },
    });

    process.env.JA_DB_PATH = path.join(tmpDir, "test.db");
    expect(isGcsStorageEnabled()).toBe(false);
  });

  it("builds a keyless ExternalAccountClient using Vercel OIDC Workload Identity Federation", async () => {
    process.env.GCS_BUCKET_NAME = "ja-evidence-bucket";
    process.env.GCS_PROJECT_ID = "ja-proj";
    process.env.GCP_PROJECT_NUMBER = "123456789012";
    process.env.GCP_WORKLOAD_IDENTITY_POOL_ID = "vercel-pool";
    process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID = "vercel-oidc";

    expect(resolveWorkloadIdentityAudience()).toBe(
      "//iam.googleapis.com/projects/123456789012/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc"
    );

    await expect(resolveGcsStorageOptions()).rejects.toThrow(
      /GCS_CLIENT_EMAIL/i
    );

    process.env.GCP_SERVICE_ACCOUNT_EMAIL =
      "storage-signer@ja-proj.iam.gserviceaccount.com";
    const opts = await resolveGcsStorageOptions();
    expect(opts.projectId).toBe("ja-proj");
    expect(opts.authClient).toBeInstanceOf(BaseExternalAccountClient);

    const extClient = opts.authClient as BaseExternalAccountClient;
    expect(extClient.getServiceAccountEmail()).toBe(
      "storage-signer@ja-proj.iam.gserviceaccount.com"
    );
    expect(extClient.projectNumber).toBe("123456789012");

    const googleAuth = new GoogleAuth({ authClient: extClient });
    const creds = await googleAuth.getCredentials();
    expect(creds.client_email).toBe(
      "storage-signer@ja-proj.iam.gserviceaccount.com"
    );

    process.env.GCS_WORKLOAD_IDENTITY_AUDIENCE =
      "https://iam.googleapis.com/projects/999/locations/global/workloadIdentityPools/p/providers/prov";
    expect(resolveWorkloadIdentityAudience()).toBe(
      "//iam.googleapis.com/projects/999/locations/global/workloadIdentityPools/p/providers/prov"
    );

    delete process.env.GCS_WORKLOAD_IDENTITY_AUDIENCE;
    delete process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID;
    expect(() => resolveWorkloadIdentityAudience()).toThrow(
      /missing: GCP_WORKLOAD_IDENTITY_PROVIDER_ID/
    );
  });

  it("generates matter-scoped V4 signed upload URLs for staged objects", async () => {
    process.env.GCS_BUCKET_NAME = "ja-evidence-bucket";
    const signed = await createGcsSignedUploadUrl({
      matterId: "m-sign",
      pathname: "staged/m-sign/abc_Contract.pdf",
      contentType: "application/pdf",
    });
    expect(signed.pathname).toBe("staged/m-sign/abc_Contract.pdf");
    expect(signed.contentType).toBe("application/pdf");
    expect(signed.signedUrl).toContain("staged/m-sign/abc_Contract.pdf");
    expect(signed.signedUrl).toContain("action=write");

    await expect(
      createGcsSignedUploadUrl({
        matterId: "m-sign",
        pathname: "staged/other-matter/abc_Contract.pdf",
        contentType: "application/pdf",
      })
    ).rejects.toThrow(/Invalid upload destination path/i);
  });

  it("stores, reads, preserves originals, and deletes matter objects via GCS", async () => {
    process.env.GCS_BUCKET_NAME = "ja-evidence-bucket";

    const payload = Buffer.from("Signed Contract Content", "utf8");
    const stored = await storeOriginalAndWorkingCopy({
      matterId: "matter-gcs-1",
      storedName: "abc123_contract.txt",
      mimeType: "text/plain",
      buffer: payload,
    });

    expect(stored.originalPath).toBe("gcs://originals/matter-gcs-1/abc123_contract.txt");
    expect(stored.storagePath).toBe("gcs://working/matter-gcs-1/abc123_contract.txt");

    const readWorking = await readStoredDocumentBytes(stored.storagePath, "matter-gcs-1");
    expect(readWorking?.toString("utf8")).toBe("Signed Contract Content");

    const readOriginal = await readStoredDocumentBytes(stored.originalPath, "matter-gcs-1");
    expect(readOriginal?.toString("utf8")).toBe("Signed Contract Content");

    // Cross-matter read is blocked even with a valid gcs:// key
    expect(await readStoredDocumentBytes(stored.originalPath, "other-matter")).toBeNull();

    // Original stays untouched if working copy is re-stored with the same name
    await storeOriginalAndWorkingCopy({
      matterId: "matter-gcs-1",
      storedName: "abc123_contract.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Modified Working Content", "utf8"),
    });
    expect(
      (await readStoredDocumentBytes(stored.originalPath, "matter-gcs-1"))?.toString("utf8")
    ).toBe("Signed Contract Content");
    expect(
      (await readStoredDocumentBytes(stored.storagePath, "matter-gcs-1"))?.toString("utf8")
    ).toBe("Modified Working Content");

    await deleteMatterFiles("matter-gcs-1");
    expect(gcsStore.size).toBe(0);
  });

  it("promotes a staged GCS object via SHA-256 streaming and server-side copy()", async () => {
    process.env.GCS_BUCKET_NAME = "ja-evidence-bucket";
    const stagedKey = "staged/m-copy/uuid_Agreement.pdf";
    const bytes = Buffer.from("Promoted PDF bytes", "utf8");
    gcsStore.set(stagedKey, {
      buffer: bytes,
      contentType: "application/pdf",
    });

    const promoted = await promoteStagedGcsObject({
      matterId: "m-copy",
      stagedPathname: stagedKey,
      filename: "Agreement.pdf",
      mimeType: "application/pdf",
    });
    expect(promoted).not.toBeNull();
    expect(promoted!.sizeBytes).toBe(bytes.length);
    expect(promoted!.originalPath).toMatch(
      /^gcs:\/\/originals\/m-copy\/[0-9a-f]{12}_Agreement\.pdf$/
    );
    expect(promoted!.storagePath).toMatch(
      /^gcs:\/\/working\/m-copy\/[0-9a-f]{12}_Agreement\.pdf$/
    );
    expect(
      (await readStoredDocumentBytes(promoted!.originalPath, "m-copy"))?.toString("utf8")
    ).toBe("Promoted PDF bytes");
  });
});
