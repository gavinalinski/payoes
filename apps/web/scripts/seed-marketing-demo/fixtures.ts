export const FIRST_NAMES = [
  "Sarah",
  "Marcus",
  "Priya",
  "Alex",
  "Jamie",
  "Taylor",
  "Nadia",
  "Omar",
  "Elena",
  "Kenji",
  "Sofia",
  "Liam",
  "Aisha",
  "Diego",
  "Hannah",
  "Noah",
  "Mei",
  "Andre",
  "Chloe",
  "Raj",
  "Isabella",
  "Felix",
  "Zara",
  "Victor",
  "Luna",
] as const;

export const LAST_NAMES = [
  "Chen",
  "Johnson",
  "Patel",
  "Rivera",
  "Kim",
  "Brooks",
  "Nguyen",
  "Hassan",
  "Martinez",
  "Tanaka",
  "Silva",
  "Okafor",
  "Dubois",
  "Kowalski",
  "Fischer",
  "Alvarez",
  "Sato",
  "Williams",
  "Garcia",
  "Singh",
  "Moretti",
  "Schmidt",
  "Okonkwo",
  "Larsen",
  "Park",
] as const;

export const EMAIL_DOMAINS = [
  "acme.co",
  "northwind.io",
  "brightlabs.dev",
  "orbitpay.com",
  "stackedhq.com",
  "meridian.app",
  "fluxcommerce.io",
  "helixstore.com",
  "novapay.co",
  "ridgeline.dev",
] as const;

export const COUNTRIES = [
  "US",
  "SG",
  "ID",
  "GB",
  "DE",
  "JP",
  "AU",
  "BR",
  "IN",
  "CA",
] as const;

export const CUSTOMER_PLANS = [
  "starter",
  "growth",
  "enterprise",
  "trial",
  "partner",
] as const;

export const PRODUCT_NAMES = [
  "Pro Subscription",
  "API Starter Pack",
  "Merchant Onboarding",
  "Premium Support",
  "Checkout Widget License",
  "Settlement Add-on",
  "Analytics Suite",
  "Team Seats (5)",
  "Custom Integration",
  "Annual Platform Fee",
  "Donation Campaign",
  "Event Ticket Bundle",
] as const;

export const PRODUCT_DESCRIPTIONS = [
  "Monthly access to Acme Payments dashboard and APIs.",
  "One-time setup for cross-asset checkout.",
  "Priority onboarding with dedicated support.",
  "Extended SLA and incident response.",
  "Embeddable checkout for storefronts.",
  "Automated settlement routing for USDC.",
  "Revenue and conversion reporting.",
  "Additional team member licenses.",
  "Shopify + WooCommerce connector setup.",
  "Discounted annual billing cycle.",
  "Community fundraiser checkout link.",
  "Conference pass with workshop access.",
] as const;

export const INVOICE_LINE_ITEMS = [
  { description: "Platform subscription", unitAmount: "49.00" },
  { description: "Settlement processing", unitAmount: "12.50" },
  { description: "API overage (March)", unitAmount: "8.75" },
  { description: "Premium support retainer", unitAmount: "120.00" },
  { description: "Onboarding package", unitAmount: "250.00" },
  { description: "Webhook delivery add-on", unitAmount: "15.00" },
  { description: "Multi-currency checkout", unitAmount: "35.00" },
  { description: "Fraud screening module", unitAmount: "22.00" },
  { description: "Custom branding", unitAmount: "18.00" },
  { description: "Data export service", unitAmount: "9.99" },
] as const;

export const PAYMENT_DESCRIPTIONS = [
  "Checkout for Pro plan",
  "Invoice settlement",
  "Payment link: donation drive",
  "Manual payment recorded",
  "Cross-asset checkout (XLM to USDC)",
  "Subscription renewal",
  "One-time integration fee",
  "Workshop registration",
  "Marketplace order #4821",
  "Partner revenue share",
] as const;

export const WEBHOOK_URLS = [
  "https://api.acme.co/webhooks/payoes",
  "https://staging.acme.co/webhooks/payoes",
] as const;

export const API_LOG_PATHS = [
  "/api/v1/payments",
  "/api/v1/payments/pay_demo123",
  "/api/v1/invoices",
  "/api/v1/invoices/inv_demo456",
  "/api/v1/customers",
  "/api/v1/payment-links",
  "/api/v1/checkout-sessions",
] as const;

export const TEAM_INVITE_EMAILS = [
  "marcus@acme.co",
  "priya@acme.co",
  "alex@acme.co",
] as const;

export const API_KEY_NAMES = [
  "Production Dashboard",
  "Staging Integrations",
  "Legacy Mobile App",
] as const;
