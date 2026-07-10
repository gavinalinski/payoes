"use client";

import { CreateOrganizationContent } from "@/ui/organizations/create-organization-content";
import type { Organization } from "@/lib/db/schema";

export function CreateOrganizationScreen({
  defaultEmail,
  onSuccess,
  redirectTo = "/dashboard/payments",
  showCloseButton = false,
  onClose,
  closeHref,
}: {
  defaultEmail?: string | null;
  onSuccess?: (organization: Organization) => void;
  redirectTo?: string;
  showCloseButton?: boolean;
  onClose?: () => void;
  closeHref?: string;
}) {
  return (
    <CreateOrganizationContent
      defaultEmail={defaultEmail}
      onSuccess={onSuccess}
      redirectTo={redirectTo}
      showCloseButton={showCloseButton}
      onClose={onClose}
      closeHref={closeHref}
    />
  );
}
