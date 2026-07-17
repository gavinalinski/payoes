import type { Payment } from "@/lib/db/schema";
import { getCheckoutPaymentLinkContext } from "@/lib/checkout/payment-link-context";
import type { PaymentLinkCustomerCollection } from "@/lib/payment-links/types";

export async function getCheckoutCustomerCollection(
  payment: Pick<Payment, "paymentLinkId">,
): Promise<PaymentLinkCustomerCollection | null> {
  const { customerCollection } = await getCheckoutPaymentLinkContext(payment);
  return customerCollection;
}
