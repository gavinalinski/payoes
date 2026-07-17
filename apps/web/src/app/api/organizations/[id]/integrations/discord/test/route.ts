import { handleNotificationTest } from "@/lib/integrations/notifications/routes";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleNotificationTest(request, id, "discord");
}
