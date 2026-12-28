import type { AuthClient } from "google-auth-library";

export interface GcpCredentialConfig {
  projectId?: string;
  credentials?: {
    client_email?: string;
    private_key?: string;
  };
  authClient?: AuthClient;
}

export function resolveGcpProjectId(): string | undefined {
  return (
    process.env.GCS_PROJECT_ID?.trim() ||
    process.env.GCP_PROJECT_ID?.trim() ||
    undefined
  );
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

export function resolveGcpServiceAccountEmail(): string | undefined {
  const email =
    process.env.GCS_CLIENT_EMAIL?.trim() ||
    process.env.GCP_SERVICE_ACCOUNT_EMAIL?.trim();
  if (!email) return undefined;
  if (/[/\\?#: \t\r\n]/.test(email)) {
    throw new Error("Invalid GCP service account email.");
  }
  return email;
}

export function getGcpAuthCacheKeyParts(): string[] {
  return [
    process.env.GCS_SERVICE_ACCOUNT_JSON || "",
    process.env.GCS_CLIENT_EMAIL || process.env.GCP_SERVICE_ACCOUNT_EMAIL || "",
    process.env.GCS_PRIVATE_KEY ? "pk" : "",
    resolveWorkloadIdentityAudience() || "",
    process.env.GCS_OIDC_AUDIENCE || "",
    resolveGcpProjectId() || "",
  ];
}

export async function resolveGcpCredentialConfig(options?: {
  vercelMissingMessage?: string;
}): Promise<GcpCredentialConfig> {
  const projectId = resolveGcpProjectId();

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

  const clientEmail = resolveGcpServiceAccountEmail();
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

  // Keyless Workload Identity Federation using Vercel OIDC tokens + IAM impersonation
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
    !process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim() &&
    options?.vercelMissingMessage
  ) {
    throw new Error(options.vercelMissingMessage);
  }

  // Fallback to Application Default Credentials (GOOGLE_APPLICATION_CREDENTIALS / gcloud ADC)
  return projectId ? { projectId } : {};
}
