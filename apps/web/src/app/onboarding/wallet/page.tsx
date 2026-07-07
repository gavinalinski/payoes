import { redirect } from "next/navigation";

export default function OnboardingWalletPage() {
  redirect("/dashboard/payments");
}
