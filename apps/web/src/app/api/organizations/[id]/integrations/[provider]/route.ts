import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { z } from "zod";
import { getOrganizationForMember } from "@/lib/organizations/settlement-wallet";
import {
  disconnectIntegration,
  getOrganizationIntegration,
  sanitizeNotificationIntegration,
  toPublicIntegration,
} from "@/lib/integrations/service";
import { getIntegrationCatalogItem } from "@/lib/integrations/catalog";
import { deleteShopifyWebhook } from "@/lib/integrations/shopify/orders";
import {
  deleteWooCommerceWebhook,
  getWooCommerceCredentials,
} from "@/lib/integrations/woocommerce/orders";
import { handleNotificationSettingsUpdate } from "@/lib/integrations/notifications/routes";
import { handleDiscordSettingsUpdate } from "@/lib/integrations/discord/routes";
import { handleSlackSettingsUpdate } from "@/lib/integrations/slack/routes";
import { isNotificationIntegrationProvider } from "@/lib/integrations/notifications/dispatch";

const providerSchema = z.enum(["shopify", "woocommerce", "discord", "slack"]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; provider: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id, provider: providerParam } = await params;
  const provider = providerSchema.parse(providerParam);
  const organization = await getOrganizationForMember(id, session.user.id);
  if (!organization) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const catalogItem = getIntegrationCatalogItem(provider);
  const fetchedIntegration = await getOrganizationIntegration(
    organization.id,
    organization.environment,
    provider,
  );
  const integration =
    fetchedIntegration &&
    (provider === "discord" || provider === "slack")
      ? await sanitizeNotificationIntegration(fetchedIntegration)
      : fetchedIntegration;

  return NextResponse.json({
    catalogItem,
    integration: integration ? toPublicIntegration(integration) : null,
  });
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; provider: string }> },
) {
  const { id, provider: providerParam } = await params;

  if (providerParam === "discord") {
    return handleDiscordSettingsUpdate(request, id);
  }

  if (providerParam === "slack") {
    return handleSlackSettingsUpdate(request, id);
  }

  if (!isNotificationIntegrationProvider(providerParam)) {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });
  }

  return handleNotificationSettingsUpdate(request, id, providerParam);
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; provider: string }> },
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id, provider: providerParam } = await params;
  const provider = providerSchema.parse(providerParam);
  const organization = await getOrganizationForMember(id, session.user.id);
  if (!organization) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const integration = await getOrganizationIntegration(
    organization.id,
    organization.environment,
    provider,
  );

  if (!integration) {
    return NextResponse.json({ error: "Integration not found" }, { status: 404 });
  }

  try {
    if (
      provider === "shopify" &&
      integration.externalWebhookId &&
      integration.status === "connected"
    ) {
      await deleteShopifyWebhook(integration, integration.externalWebhookId);
    }

    if (provider === "woocommerce" && integration.externalWebhookId) {
      const credentials = getWooCommerceCredentials(integration);
      if (credentials) {
        await deleteWooCommerceWebhook({
          storeUrl: integration.storeIdentifier,
          credentials,
          webhookId: integration.externalWebhookId,
        });
      }
    }
  } catch {
    // Best effort remote cleanup.
  }

  const updated = await disconnectIntegration(integration);
  return NextResponse.json({
    integration: updated ? toPublicIntegration(updated) : null,
  });
}
