import { WebhookEventLogsPanel } from "@/ui/developers/webhook-event-logs-panel";
import { getDashboardOrganization } from "@/lib/dashboard/get-organization";

export default async function WebhookDetailPage({
  params,
}: {
  params: Promise<{ webhookId: string }>;
}) {
  const organization = await getDashboardOrganization();
  const { webhookId } = await params;

  return (
    <WebhookEventLogsPanel
      organizationId={organization.id}
      webhookId={webhookId}
    />
  );
}
