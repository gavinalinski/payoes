import { auth } from "@/auth";
import { NextResponse } from "next/server";
import {
  deletePaymentLink,
  getPaymentLinkForOrganization,
  serializePaymentLink,
} from "@/lib/payment-links/service";
import { getOrganizationForMember } from "@/lib/organizations/settlement-wallet";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; linkId: string }> }
) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id, linkId } = await params;
  const organization = await getOrganizationForMember(id, session.user.id);

  if (!organization) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const link = await getPaymentLinkForOrganization(
    linkId,
    organization.id,
    organization.environment
  );

  if (!link) {
    return NextResponse.json({ error: "Payment link not found" }, { status: 404 });
  }

  return NextResponse.json(await serializePaymentLink(link, { includeItems: true }));
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string; linkId: string }> }
) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id, linkId } = await params;
  const organization = await getOrganizationForMember(id, session.user.id);

  if (!organization) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    await deletePaymentLink(linkId, organization.id, organization.environment);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to delete payment link",
      },
      { status: 400 }
    );
  }
}
