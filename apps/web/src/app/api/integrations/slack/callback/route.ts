import { redirect } from "next/navigation";
import { exchangeSlackOAuthCode } from "@/lib/integrations/slack/oauth";
import { parseIntegrationOAuthState } from "@/lib/integrations/state";
import {
  getOrganizationIntegration,
  markIntegrationError,
  markSlackBotTeamConnected,
  upsertPendingSlackIntegration,
} from "@/lib/integrations/service";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  const error = url.searchParams.get("error");

  if (error) {
    redirect(`/dashboard/integrations/slack?error=${encodeURIComponent(error)}`);
  }

  if (!state || !code) {
    redirect("/dashboard/integrations/slack?error=missing_params");
  }

  const parsedState = parseIntegrationOAuthState(state);
  if (!parsedState || parsedState.provider !== "slack") {
    redirect("/dashboard/integrations/slack?error=invalid_state");
  }

  const integration =
    (await getOrganizationIntegration(
      parsedState.organizationId,
      parsedState.environment,
      "slack",
    )) ??
    (await upsertPendingSlackIntegration({
      organizationId: parsedState.organizationId,
      environment: parsedState.environment,
    }));

  try {
    const oauth = await exchangeSlackOAuthCode(code);

    await markSlackBotTeamConnected({
      integrationId: integration.id,
      teamId: oauth.teamId,
      teamName: oauth.teamName,
      botToken: oauth.botToken,
    });
  } catch (connectError) {
    await markIntegrationError(
      integration.id,
      connectError instanceof Error
        ? connectError.message
        : "Slack connection failed",
    );
    redirect("/dashboard/integrations/slack?error=connect_failed");
  }

  redirect("/dashboard/integrations/slack?connected=1");
}
