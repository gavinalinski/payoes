import { handleSlackComplete } from "@/lib/integrations/slack/routes";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleSlackComplete(request, id);
}
