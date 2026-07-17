import { redirect } from "next/navigation";
import { fetchDiscordGuild } from "@/lib/integrations/discord/bot";
import { parseIntegrationOAuthState } from "@/lib/integrations/state";
import {
  getOrganizationIntegration,
  markDiscordBotGuildConnected,
  markIntegrationError,
  upsertPendingDiscordIntegration,
} from "@/lib/integrations/service";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state");
  const guildId = url.searchParams.get("guild_id");
  const error = url.searchParams.get("error");

  if (error) {
    redirect(`/dashboard/integrations/discord?error=${encodeURIComponent(error)}`);
  }

  if (!state || !guildId) {
    redirect("/dashboard/integrations/discord?error=missing_params");
  }

  const parsedState = parseIntegrationOAuthState(state);
  if (!parsedState || parsedState.provider !== "discord") {
    redirect("/dashboard/integrations/discord?error=invalid_state");
  }

  const integration =
    (await getOrganizationIntegration(
      parsedState.organizationId,
      parsedState.environment,
      "discord",
    )) ??
    (await upsertPendingDiscordIntegration({
      organizationId: parsedState.organizationId,
      environment: parsedState.environment,
    }));

  try {
    const guild = await fetchDiscordGuild(guildId);

    await markDiscordBotGuildConnected({
      integrationId: integration.id,
      guildId: guild.id,
      guildName: guild.name,
    });
  } catch (connectError) {
    await markIntegrationError(
      integration.id,
      connectError instanceof Error
        ? connectError.message
        : "Discord connection failed",
    );
    redirect("/dashboard/integrations/discord?error=connect_failed");
  }

  redirect("/dashboard/integrations/discord?connected=1");
}
