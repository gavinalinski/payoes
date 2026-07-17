import { NextResponse } from "next/server";
import { handleDiscordConnect } from "@/lib/integrations/discord/routes";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return handleDiscordConnect(id);
}
