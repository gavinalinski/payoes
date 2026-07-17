import type { AllowedAsset } from "@/lib/assets/types";

export function buildCheckoutManualPaymentQrValue(input: {
  destination: string;
  amount: string;
  paidAsset?: AllowedAsset | null;
}) {
  let uri = `web+stellar:pay?destination=${encodeURIComponent(input.destination)}&amount=${encodeURIComponent(input.amount)}`;

  if (
    input.paidAsset &&
    input.paidAsset.asset_code !== "XLM" &&
    input.paidAsset.issuer_address
  ) {
    uri += `&asset_code=${encodeURIComponent(input.paidAsset.asset_code)}&asset_issuer=${encodeURIComponent(input.paidAsset.issuer_address)}`;
  }

  return uri;
}
