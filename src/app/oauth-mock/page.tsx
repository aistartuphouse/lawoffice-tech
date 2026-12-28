import { notFound } from "next/navigation";
import { connection } from "next/server";
import {
  isDevOAuthMockEnabled,
  isOAuthProviderId,
  OAUTH_PROVIDER_DEFINITIONS,
} from "@/lib/auth/oauth-providers";
import { DevOAuthMockView } from "@/components/auth/DevOAuthMockView";

export default async function DevOAuthMockPage({
  searchParams,
}: {
  searchParams: Promise<{
    provider?: string;
    state?: string;
    intent?: string;
  }>;
}) {
  await connection();
  if (!isDevOAuthMockEnabled()) {
    notFound();
  }

  const params = await searchParams;
  const provider = params.provider || "";
  const state = params.state || "";
  const intent = params.intent === "link" ? "link" : "login";

  if (!isOAuthProviderId(provider) || !state) {
    notFound();
  }

  const def = OAUTH_PROVIDER_DEFINITIONS[provider];
  return (
    <DevOAuthMockView
      provider={provider}
      providerName={def.name}
      state={state}
      intent={intent}
    />
  );
}
