import { handleSlackConnect } from "@/lib/integrations/slack/routes";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleSlackConnect(id);
}
