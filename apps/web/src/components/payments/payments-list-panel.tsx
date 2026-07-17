"use client";

import type { Organization } from "@/lib/db/schema";
import { PaymentsTable } from "@/ui/payments/payments-table";

type PaymentsListPanelProps = {
  organizationId: string;
  environment: Organization["environment"];
  embedded?: boolean;
  reloadKey?: number;
};

export function PaymentsListPanel({
  organizationId,
  environment,
  embedded = false,
  reloadKey = 0,
}: PaymentsListPanelProps) {
  return (
    <PaymentsTable
      organizationId={organizationId}
      environment={environment}
      refreshKey={reloadKey}
      embedded={embedded}
    />
  );
}
