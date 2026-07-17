"use client";

import { WEBHOOK_EVENTS } from "@/constants/webhooks/events";
import { cn } from "@/lib/utils";

const EVENT_LABELS: Record<(typeof WEBHOOK_EVENTS)[number], string> = {
  "payment.created": "Payment created",
  "payment.completed": "Payment completed",
  "payment.failed": "Payment failed",
  "payment.expired": "Payment expired",
  "payment.refunded": "Payment refunded",
  "payment.settlement_failed": "Payment settlement failed",
};

export function WebhookEventsPicker({
  value,
  onChange,
  disabled = false,
  showEventKey = true,
}: {
  value: string[];
  onChange: (events: string[]) => void;
  disabled?: boolean;
  showEventKey?: boolean;
}) {
  function toggle(event: (typeof WEBHOOK_EVENTS)[number]) {
    if (value.includes(event)) {
      onChange(value.filter((item) => item !== event));
      return;
    }

    onChange([...value, event]);
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {WEBHOOK_EVENTS.map((event) => {
        const checked = value.includes(event);

        return (
          <label
            key={event}
            className={cn(
              "flex cursor-pointer items-start gap-3 rounded-md py-1.5",
              disabled && "pointer-events-none opacity-60",
            )}
          >
            <input
              type="checkbox"
              className="mt-0.5 rounded border-neutral-300"
              checked={checked}
              disabled={disabled}
              onChange={() => toggle(event)}
            />
            <span className="block text-sm text-neutral-900">
              {EVENT_LABELS[event]}
            </span>
            {showEventKey ? (
              <span className="block font-mono text-xs text-neutral-500">
                {event}
              </span>
            ) : null}
          </label>
        );
      })}
    </div>
  );
}
