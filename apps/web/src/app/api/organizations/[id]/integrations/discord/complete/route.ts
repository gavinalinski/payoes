import { handleDiscordComplete } from "@/lib/integrations/discord/routes";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleDiscordComplete(request, id);
}
