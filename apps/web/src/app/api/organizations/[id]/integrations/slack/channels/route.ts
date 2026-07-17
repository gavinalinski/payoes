import { handleSlackChannels } from "@/lib/integrations/slack/routes";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleSlackChannels(id);
}
