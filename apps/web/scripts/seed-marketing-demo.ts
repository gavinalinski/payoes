#!/usr/bin/env tsx
/**
 * Marketing demo seed for Acme Payments org.
 *
 * Usage:
 *   DATABASE_URL=postgresql://... npm run db:seed-demo --workspace=web
 *   DATABASE_URL=postgresql://... npm run db:seed-demo --workspace=web -- --dry-run
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { ISSUER_ENV_KEYS } from "../src/constants/assets/issuer-env-keys";
import {
  OFFICIAL_STELLAR_ISSUERS,
  type OfficialIssuerAssetCode,
} from "../src/constants/assets/issuers";
import * as schema from "../src/lib/db/schema";
import {
  API_KEY_NAMES,
  API_LOG_PATHS,
  COUNTRIES,
  CUSTOMER_PLANS,
  EMAIL_DOMAINS,
  FIRST_NAMES,
  INVOICE_LINE_ITEMS,
  LAST_NAMES,
  PAYMENT_DESCRIPTIONS,
  PRODUCT_DESCRIPTIONS,
  PRODUCT_NAMES,
  TEAM_INVITE_EMAILS,
  WEBHOOK_URLS,
} from "./seed-marketing-demo/fixtures";
import {
  addDays,
  addMinutes,
  chance,
  createPublicId,
  createRng,
  createStellarAddress,
  createTxHash,
  demoMetadata,
  floatBetween,
  intBetween,
  pick,
  randomDateInRange,
  type Rng,
} from "./seed-marketing-demo/generators";

type OrgRow = typeof schema.organizations.$inferSelect;
type UserRow = typeof schema.users.$inferSelect;

type SeedContext = {
  rng: Rng;
  dryRun: boolean;
  days: number;
  organization: OrgRow;
  user: UserRow;
  environment: "sandbox" | "production";
  receivingAddress: string;
  merchantAssets: MerchantAsset[];
  counts: Record<string, number>;
};

type AllowedAsset = { asset_code: string; issuer_address: string | null };

type MerchantAsset = AllowedAsset & {
  displayName: string;
  isDefault: boolean;
};

const DEMO_MERCHANT_ASSET_CODES = [
  "USDC",
  "XLM",
  "EURC",
  "PYUSD",
  "AUDD",
] as const;

const DEMO_ASSET_DISPLAY_NAMES: Record<string, string> = {
  USDC: "USDC",
  XLM: "XLM",
  EURC: "EURC",
  PYUSD: "PYUSD",
  AUDD: "AUDD",
};

function parseArgs() {
  const args = process.argv.slice(2);
  const flags = new Map<string, string | boolean>();

  for (const arg of args) {
    if (arg === "--dry-run") {
      flags.set("dry-run", true);
      continue;
    }

    const [key, value] = arg.split("=");
    if (key?.startsWith("--") && value) {
      flags.set(key.slice(2), value);
    }
  }

  return {
    dryRun: flags.get("dry-run") === true,
    email: String(flags.get("email") ?? "team.payoes@gmail.com"),
    orgName: String(flags.get("org-name") ?? "Acme"),
    days: Number(flags.get("days") ?? "90"),
    seed: flags.has("seed") ? Number(flags.get("seed")) : undefined,
    orgId: flags.has("org-id") ? String(flags.get("org-id")) : undefined,
  };
}

function hashApiKey(rawKey: string) {
  return createHash("sha256").update(rawKey).digest("hex");
}

function resolveIssuerForAsset(
  assetCode: string,
  environment: "sandbox" | "production",
): string | null {
  if (assetCode === "XLM") {
    return null;
  }

  const envKey =
    ISSUER_ENV_KEYS[assetCode as OfficialIssuerAssetCode]?.[environment];
  const fromEnv = envKey ? process.env[envKey]?.trim() : undefined;

  if (fromEnv) {
    return fromEnv;
  }

  return (
    OFFICIAL_STELLAR_ISSUERS[assetCode as OfficialIssuerAssetCode]?.[
      environment
    ] ?? null
  );
}

function toAllowedAssets(assets: MerchantAsset[]): AllowedAsset[] {
  return assets.map(({ asset_code, issuer_address }) => ({
    asset_code,
    issuer_address,
  }));
}

function paidAssetIssuer(asset: AllowedAsset): string | null {
  return asset.asset_code === "XLM" ? null : asset.issuer_address;
}

function buildFallbackMerchantAssets(
  environment: "sandbox" | "production",
): MerchantAsset[] {
  return DEMO_MERCHANT_ASSET_CODES.map((assetCode, index) => ({
    asset_code: assetCode,
    issuer_address: resolveIssuerForAsset(assetCode, environment),
    displayName: DEMO_ASSET_DISPLAY_NAMES[assetCode] ?? assetCode,
    isDefault: index === 0,
  }));
}

function increment(ctx: SeedContext, key: string, by = 1) {
  ctx.counts[key] = (ctx.counts[key] ?? 0) + by;
}

async function ensureAcmeOrganization(
  db: ReturnType<typeof drizzle<typeof schema>>,
  user: UserRow,
  orgNameFilter: string,
  dryRun: boolean,
): Promise<OrgRow | null> {
  if (!orgNameFilter.toLowerCase().includes("acme")) {
    return null;
  }

  const baseSlug = "acme-payments";
  let slug = baseSlug;
  let suffix = 1;

  while (true) {
    const [existingSlug] = await db
      .select({ id: schema.organizations.id })
      .from(schema.organizations)
      .where(eq(schema.organizations.slug, slug))
      .limit(1);

    if (!existingSlug) {
      break;
    }

    suffix += 1;
    slug = `${baseSlug}-${suffix}`;
  }

  if (dryRun) {
    return {
      id: "dry-acme-org",
      name: "Acme Payments",
      email: user.email,
      website: "https://acme.co",
      description: "Demo merchant for marketing videos",
      logoUrl: null,
      logoInitials: "AP",
      slug,
      environment: "sandbox",
      verificationStatus: "unverified",
      verifiedAt: null,
      verificationExpiresAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }

  const [organization] = await db
    .insert(schema.organizations)
    .values({
      name: "Acme Payments",
      email: user.email,
      website: "https://acme.co",
      description: "Demo merchant for marketing videos",
      logoInitials: "AP",
      slug,
      environment: "sandbox",
    })
    .returning();

  await db.insert(schema.organizationMembers).values({
    organizationId: organization.id,
    userId: user.id,
    role: "owner",
  });

  return organization;
}

async function resolveOrganization(
  db: ReturnType<typeof drizzle<typeof schema>>,
  email: string,
  orgNameFilter: string,
  dryRun: boolean,
  orgId?: string,
) {
  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!user) {
    throw new Error(`User not found: ${email}`);
  }

  const memberships = await db
    .select({
      organization: schema.organizations,
    })
    .from(schema.organizationMembers)
    .innerJoin(
      schema.organizations,
      eq(schema.organizationMembers.organizationId, schema.organizations.id),
    )
    .where(eq(schema.organizationMembers.userId, user.id));

  let candidates = memberships
    .map((row) => row.organization)
    .filter((org) =>
      org.name.toLowerCase().includes(orgNameFilter.toLowerCase()),
    );

  if (orgId) {
    candidates = candidates.filter((org) => org.id === orgId);
  }

  if (candidates.length === 0) {
    const created = await ensureAcmeOrganization(
      db,
      user,
      orgNameFilter,
      dryRun,
    );

    if (created) {
      return { user, organization: created };
    }

    throw new Error(
      `No organization matching "${orgNameFilter}" for user ${email}`,
    );
  }

  const organization =
    candidates.find((org) => org.name.toLowerCase().includes("acme payment")) ??
    candidates.sort((a, b) => a.name.localeCompare(b.name))[0]!;

  if (organization.environment !== "sandbox") {
    throw new Error(
      `Organization "${organization.name}" is ${organization.environment}; expected sandbox`,
    );
  }

  return { user, organization };
}

async function ensureAssets(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const defaults = DEMO_MERCHANT_ASSET_CODES.map((assetCode, index) => ({
    assetCode,
    displayName: DEMO_ASSET_DISPLAY_NAMES[assetCode] ?? assetCode,
    isDefault: index === 0 ? 1 : 0,
  }));

  for (const item of defaults) {
    const [existing] = await db
      .select({ id: schema.organizationAssets.id })
      .from(schema.organizationAssets)
      .where(
        and(
          eq(schema.organizationAssets.organizationId, ctx.organization.id),
          eq(schema.organizationAssets.assetCode, item.assetCode),
        ),
      )
      .limit(1);

    if (existing) {
      continue;
    }

    if (ctx.dryRun) {
      increment(ctx, "assets");
      continue;
    }

    await db.insert(schema.organizationAssets).values({
      organizationId: ctx.organization.id,
      assetCode: item.assetCode,
      issuerAddress: resolveIssuerForAsset(item.assetCode, ctx.environment),
      displayName: item.displayName,
      isVerified: 1,
      isEnabled: 1,
      isDefault: item.isDefault,
    });
    increment(ctx, "assets");
  }
}

async function loadMerchantAssets(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
): Promise<MerchantAsset[]> {
  const rows = await db
    .select()
    .from(schema.organizationAssets)
    .where(
      and(
        eq(schema.organizationAssets.organizationId, ctx.organization.id),
        eq(schema.organizationAssets.isEnabled, 1),
      ),
    );

  if (rows.length === 0) {
    return buildFallbackMerchantAssets(ctx.environment);
  }

  const assets = rows
    .sort((a, b) => {
      if (a.isDefault !== b.isDefault) {
        return b.isDefault - a.isDefault;
      }

      return a.createdAt.getTime() - b.createdAt.getTime();
    })
    .map((row) => ({
      asset_code: row.assetCode,
      issuer_address: row.issuerAddress,
      displayName: row.displayName,
      isDefault: Boolean(row.isDefault),
    }));

  const existingCodes = new Set(assets.map((asset) => asset.asset_code));
  const fallback = buildFallbackMerchantAssets(ctx.environment);

  for (const asset of fallback) {
    if (!existingCodes.has(asset.asset_code)) {
      assets.push(asset);
    }
  }

  return assets;
}

async function ensureReceivingWallet(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const [existing] = await db
    .select()
    .from(schema.organizationSettlementWallets)
    .where(
      and(
        eq(
          schema.organizationSettlementWallets.organizationId,
          ctx.organization.id,
        ),
        eq(schema.organizationSettlementWallets.environment, ctx.environment),
      ),
    )
    .limit(1);

  if (existing) {
    return existing.stellarAddress;
  }

  const address = createStellarAddress(`receiving-${ctx.organization.id}`);
  const acceptedAssets = ctx.merchantAssets.map((asset) => asset.asset_code);

  if (!ctx.dryRun) {
    await db.insert(schema.organizationSettlementWallets).values({
      organizationId: ctx.organization.id,
      environment: ctx.environment,
      stellarAddress: address,
      acceptedAssets,
      walletProvider: "freighter",
    });
  }

  increment(ctx, "receiving_wallets");
  return address;
}

async function seedCustomers(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const rows: (typeof schema.customers.$inferInsert)[] = [];
  const usedEmails = new Set<string>();

  for (let i = 0; i < 25; i += 1) {
    const first = pick(ctx.rng, FIRST_NAMES);
    const last = pick(ctx.rng, LAST_NAMES);
    const domain = pick(ctx.rng, EMAIL_DOMAINS);
    let email = `${first.toLowerCase()}.${last.toLowerCase()}${i}@${domain}`;

    while (usedEmails.has(email)) {
      email = `${first.toLowerCase()}.${last.toLowerCase()}${i}-${intBetween(ctx.rng, 10, 99)}@${domain}`;
    }
    usedEmails.add(email);

    rows.push({
      publicId: createPublicId("cus"),
      organizationId: ctx.organization.id,
      environment: ctx.environment,
      email,
      name: `${first} ${last}`,
      primaryStellarAddress: chance(ctx.rng, 0.45)
        ? createStellarAddress(`customer-${i}-${email}`)
        : null,
      notes: chance(ctx.rng, 0.3)
        ? `Demo customer for ${pick(ctx.rng, CUSTOMER_PLANS)} plan`
        : null,
      metadata: demoMetadata({
        country: pick(ctx.rng, COUNTRIES),
        plan: pick(ctx.rng, CUSTOMER_PLANS),
      }),
      createdAt: randomDateInRange(
        ctx.rng,
        addDays(new Date(), -ctx.days),
        new Date(),
      ),
    });
  }

  if (ctx.dryRun) {
    increment(ctx, "customers", rows.length);
    return rows.map((row, index) => ({
      ...row,
      id: `dry-customer-${index}`,
    })) as (typeof schema.customers.$inferSelect)[];
  }

  const inserted = await db
    .insert(schema.customers)
    .values(rows)
    .returning();
  increment(ctx, "customers", inserted.length);
  return inserted;
}

async function seedPaymentLinks(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const links: (typeof schema.paymentLinks.$inferSelect)[] = [];
  const allowedAssets = toAllowedAssets(ctx.merchantAssets);

  for (let i = 0; i < 10; i += 1) {
    const settlementAsset =
      ctx.merchantAssets[i % ctx.merchantAssets.length]!;
    const amount = floatBetween(ctx.rng, 9, 499);
    const productName = pick(ctx.rng, PRODUCT_NAMES);
    const createdAt = randomDateInRange(
      ctx.rng,
      addDays(new Date(), -ctx.days),
      new Date(),
    );

    const linkValues: typeof schema.paymentLinks.$inferInsert = {
      publicId: createPublicId("plink"),
      organizationId: ctx.organization.id,
      environment: ctx.environment,
      amount,
      currencyCode: "USD",
      settlementAsset: settlementAsset.asset_code,
      settlementAssetIssuer: settlementAsset.issuer_address,
      allowedAssets,
      description: pick(ctx.rng, PAYMENT_DESCRIPTIONS),
      productName,
      productDescription: pick(ctx.rng, PRODUCT_DESCRIPTIONS),
      active: chance(ctx.rng, 0.8) ? 1 : 0,
      metadata: demoMetadata({ campaign: `link-${i + 1}` }),
      createdAt,
      updatedAt: createdAt,
    };

    if (ctx.dryRun) {
      links.push({
        ...linkValues,
        id: `dry-link-${i}`,
        customerCollection: {
          collect_customer_name: false,
          collect_business_name: false,
          collect_customer_address: false,
          require_phone_number: false,
        },
      } as typeof schema.paymentLinks.$inferSelect);
      increment(ctx, "payment_links");
      continue;
    }

    const [link] = await db
      .insert(schema.paymentLinks)
      .values(linkValues)
      .returning();

    const itemCount = intBetween(ctx.rng, 1, 3);
    const items = Array.from({ length: itemCount }, (_, itemIndex) => {
      const unitAmount = floatBetween(ctx.rng, 5, 150);
      return {
        paymentLinkId: link.id,
        description: `${productName} — ${pick(ctx.rng, PRODUCT_DESCRIPTIONS)}`,
        quantity: String(intBetween(ctx.rng, 1, 5)),
        unitAmount,
        sortOrder: itemIndex,
        createdAt,
      };
    });

    await db.insert(schema.paymentLinkItems).values(items);
    increment(ctx, "payment_link_items", items.length);
    links.push(link);
    increment(ctx, "payment_links");
  }

  return links;
}

type PaymentStatus = (typeof schema.payments.$inferSelect)["status"];
type PaymentSource = (typeof schema.payments.$inferSelect)["sourceType"];

function buildStatusPlan(count: number, rng: Rng): PaymentStatus[] {
  const statuses: PaymentStatus[] = [];

  const pushMany = (status: PaymentStatus, amount: number) => {
    for (let i = 0; i < amount; i += 1) {
      statuses.push(status);
    }
  };

  pushMany("completed", Math.round(count * 0.55));
  pushMany("pending", Math.round(count * 0.15));
  pushMany("failed", Math.round(count * 0.12));
  pushMany("expired", Math.round(count * 0.1));
  pushMany("settling", Math.round(count * 0.04));
  pushMany("settlement_failed", Math.max(1, Math.round(count * 0.04)));

  while (statuses.length < count) {
    statuses.push("completed");
  }

  while (statuses.length > count) {
    statuses.pop();
  }

  for (let i = statuses.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [statuses[i], statuses[j]] = [statuses[j]!, statuses[i]!];
  }

  return statuses;
}

async function seedPayments(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
  customers: (typeof schema.customers.$inferSelect)[],
  paymentLinks: (typeof schema.paymentLinks.$inferSelect)[],
) {
  const allowedAssets = toAllowedAssets(ctx.merchantAssets);
  const statuses = buildStatusPlan(70, ctx.rng);
  const sourceTypes: PaymentSource[] = [
    "checkout_session",
    "invoice",
    "payment_link",
    "direct",
  ];

  const rows: (typeof schema.payments.$inferInsert)[] = [];
  const now = new Date();
  const rangeStart = addDays(now, -ctx.days);

  for (let i = 0; i < 70; i += 1) {
    const status = statuses[i]!;
    const sourceType = sourceTypes[i % sourceTypes.length]!;
    const customer = customers[i % customers.length]!;
    const pricingAmount = floatBetween(ctx.rng, 12, 890);
    const createdAt = randomDateInRange(ctx.rng, rangeStart, now);
    const settlementAsset =
      ctx.merchantAssets[i % ctx.merchantAssets.length]!;
    const paidAsset = pick(ctx.rng, ctx.merchantAssets);
    const isCrossAsset = paidAsset.asset_code !== settlementAsset.asset_code;
    const isFallback =
      isCrossAsset &&
      paidAsset.asset_code === "XLM" &&
      settlementAsset.asset_code !== "XLM" &&
      status === "completed" &&
      chance(ctx.rng, 0.2);
    const quotedPaidAmount = isCrossAsset
      ? floatBetween(ctx.rng, 20, 500, 7)
      : pricingAmount;
    const quotedSettlementAmount = isCrossAsset
      ? floatBetween(ctx.rng, 10, 120, 2)
      : pricingAmount;
    const quoteRate = isCrossAsset
      ? floatBetween(ctx.rng, 0.08, 0.15, 6)
      : "1.000000";
    const platformFee = floatBetween(ctx.rng, 0.1, 4.5, 7);
    const merchantSettlement = isFallback
      ? quotedPaidAmount
      : floatBetween(ctx.rng, 8, 100, 2);
    const paymentLink =
      sourceType === "payment_link"
        ? paymentLinks[i % paymentLinks.length]
        : null;

    const confirmedAt =
      status === "completed" ||
      status === "settling" ||
      status === "settlement_failed"
        ? addMinutes(createdAt, intBetween(ctx.rng, 3, 180))
        : null;

    const txHash =
      status === "completed" ||
      status === "settling" ||
      status === "settlement_failed" ||
      status === "failed"
        ? createTxHash(`payment-${i}`)
        : null;

    rows.push({
      publicId: createPublicId("pay"),
      organizationId: ctx.organization.id,
      customerId: customer.id,
      sourceType,
      paymentLinkId: paymentLink?.id ?? null,
      environment: ctx.environment,
      amount: "0.0000001",
      pricingCurrency: "USD",
      pricingAmount,
      quotedPaidAmount,
      quotedSettlementAmount,
      quoteRate,
      settlementQuoteRate: isCrossAsset ? quoteRate : null,
      settlementAsset: settlementAsset.asset_code,
      settlementAssetIssuer: settlementAsset.issuer_address,
      allowedAssets,
      paidAsset:
        status === "completed" || status === "settling"
          ? paidAsset.asset_code
          : null,
      paidAssetIssuer:
        status === "completed" || status === "settling"
          ? paidAssetIssuer(paidAsset)
          : null,
      status,
      paymentFlow: "escrow",
      blockchainStatus:
        status === "completed" ? "confirmed" : status === "failed" ? "failed" : "not_started",
      platformFeeAmount: platformFee,
      merchantSettlementAmount:
        status === "completed" || status === "settling" || status === "settlement_failed"
          ? merchantSettlement
          : null,
      receivingAddress: ctx.receivingAddress,
      depositAddress: createStellarAddress(`deposit-${i}`),
      payerAddress:
        status !== "pending" && status !== "expired"
          ? createStellarAddress(`payer-${i}`)
          : null,
      description: pick(ctx.rng, PAYMENT_DESCRIPTIONS),
      metadata: isFallback
        ? demoMetadata({
            settlement_mode: "paid_asset_fallback",
            settlement_fallback_reason: "insufficient_operator_usdc",
          })
        : demoMetadata({ batch: `payments-${Math.floor(i / 10) + 1}` }),
      memo: `pay-demo-${i}`,
      expiresAt: addMinutes(createdAt, 60),
      txHash,
      depositTxHash: txHash,
      settlementTxHash:
        status === "completed" && isCrossAsset
          ? createTxHash(`settlement-${i}`)
          : status === "completed"
            ? txHash
            : null,
      receivedAmount:
        status === "completed" || status === "settling"
          ? quotedPaidAmount
          : null,
      confirmedAt,
      createdAt,
      updatedAt: confirmedAt ?? createdAt,
    });
  }

  if (ctx.dryRun) {
    increment(ctx, "payments", rows.length);
    return rows.map((row, index) => ({
      ...row,
      id: `dry-payment-${index}`,
    })) as (typeof schema.payments.$inferSelect)[];
  }

  const inserted = await db.insert(schema.payments).values(rows).returning();
  increment(ctx, "payments", inserted.length);
  return inserted;
}

async function seedCheckoutSessions(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
  payments: (typeof schema.payments.$inferSelect)[],
  customers: (typeof schema.customers.$inferSelect)[],
) {
  const checkoutPayments = payments.filter(
    (payment) => payment.sourceType === "checkout_session",
  );
  const sessionStatuses: Array<"open" | "complete" | "expired"> = [
    "open",
    "complete",
    "expired",
  ];

  const rows = checkoutPayments.map((payment, index) => {
    const status =
      payment.status === "completed"
        ? "complete"
        : payment.status === "expired"
          ? "expired"
          : pick(ctx.rng, sessionStatuses);

    return {
      publicId: createPublicId("cs"),
      organizationId: ctx.organization.id,
      paymentId: payment.id,
      customerId: payment.customerId ?? customers[index % customers.length]!.id,
      status,
      successUrl: "https://acme.co/checkout/success",
      cancelUrl: "https://acme.co/checkout/cancel",
      expiresAt: payment.expiresAt,
      createdAt: payment.createdAt,
      updatedAt: payment.updatedAt,
    } satisfies typeof schema.checkoutSessions.$inferInsert;
  });

  if (ctx.dryRun) {
    increment(ctx, "checkout_sessions", rows.length);
    return;
  }

  if (rows.length > 0) {
    await db.insert(schema.checkoutSessions).values(rows);
  }
  increment(ctx, "checkout_sessions", rows.length);
}

async function seedInvoices(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
  customers: (typeof schema.customers.$inferSelect)[],
  payments: (typeof schema.payments.$inferSelect)[],
) {
  const invoiceStatuses: Array<"draft" | "open" | "paid" | "void"> = [
    "draft",
    "open",
    "paid",
    "void",
  ];
  const completedPayments = payments.filter(
    (payment) => payment.status === "completed",
  );

  for (let i = 0; i < 18; i += 1) {
    const customer = customers[i % customers.length]!;
    const status = invoiceStatuses[i % invoiceStatuses.length]!;
    const lineItem = INVOICE_LINE_ITEMS[i % INVOICE_LINE_ITEMS.length]!;
    const quantity = String(intBetween(ctx.rng, 1, 4));
    const amount = (
      Number(lineItem.unitAmount) * Number(quantity)
    ).toFixed(2);
    const createdAt = randomDateInRange(
      ctx.rng,
      addDays(new Date(), -ctx.days),
      new Date(),
    );
    const paidPayment =
      status === "paid" ? completedPayments[i % completedPayments.length] : null;

    const invoiceValues: typeof schema.invoices.$inferInsert = {
      publicId: createPublicId("inv"),
      organizationId: ctx.organization.id,
      environment: ctx.environment,
      customerId: customer.id,
      amount,
      currencyCode: "USD",
      description: `Invoice for ${pick(ctx.rng, PRODUCT_NAMES)}`,
      status,
      metadata: demoMetadata({ sequence: String(i + 1) }),
      dueAt: addDays(createdAt, intBetween(ctx.rng, 7, 30)),
      paidAt: status === "paid" ? addDays(createdAt, 3) : null,
      invoiceNumber: `INV-${2026}${String(i + 1).padStart(4, "0")}`,
      sentAt: status === "open" || status === "paid" ? addDays(createdAt, 1) : null,
      createdAt,
      updatedAt: createdAt,
    };

    if (ctx.dryRun) {
      increment(ctx, "invoices");
      increment(ctx, "invoice_items");
      continue;
    }

    const [invoice] = await db
      .insert(schema.invoices)
      .values(invoiceValues)
      .returning();

    await db.insert(schema.invoiceItems).values({
      invoiceId: invoice.id,
      description: lineItem.description,
      quantity,
      unitAmount: lineItem.unitAmount,
      sortOrder: 0,
      createdAt,
    });
    increment(ctx, "invoice_items");

    if (paidPayment) {
      await db
        .update(schema.payments)
        .set({
          invoiceId: invoice.id,
          sourceType: "invoice",
          updatedAt: new Date(),
        })
        .where(eq(schema.payments.id, paidPayment.id));
    }

    increment(ctx, "invoices");
  }
}

async function seedStellarTransactions(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
  payments: (typeof schema.payments.$inferSelect)[],
) {
  const completed = payments.filter(
    (payment) => payment.status === "completed" && payment.txHash,
  );
  const selected = completed.slice(0, 30);

  const rows = selected.map((payment, index) => ({
    organizationId: ctx.organization.id,
    paymentId: payment.id,
    environment: ctx.environment,
    txHash: payment.txHash!,
    ledgerSequence: intBetween(ctx.rng, 500000, 900000) + index,
    sourceAccount: payment.payerAddress,
    transactionKind: "classic_payment" as const,
    confirmedAt: payment.confirmedAt,
    createdAt: payment.confirmedAt ?? payment.createdAt,
  }));

  if (ctx.dryRun) {
    increment(ctx, "stellar_transactions", rows.length);
    return;
  }

  if (rows.length > 0) {
    await db.insert(schema.stellarTransactions).values(rows);
  }
  increment(ctx, "stellar_transactions", rows.length);
}

async function seedIntegrations(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
  payments: (typeof schema.payments.$inferSelect)[],
) {
  const providers = ["shopify", "discord"] as const;
  const integrationIds: string[] = [];

  for (const provider of providers) {
    if (ctx.dryRun) {
      integrationIds.push(`dry-${provider}`);
      increment(ctx, "integrations");
      continue;
    }

    const [existing] = await db
      .select()
      .from(schema.organizationIntegrations)
      .where(
        and(
          eq(schema.organizationIntegrations.organizationId, ctx.organization.id),
          eq(schema.organizationIntegrations.environment, ctx.environment),
          eq(schema.organizationIntegrations.provider, provider),
        ),
      )
      .limit(1);

    if (existing) {
      integrationIds.push(existing.id);
      continue;
    }

    const [integration] = await db
      .insert(schema.organizationIntegrations)
      .values({
        organizationId: ctx.organization.id,
        environment: ctx.environment,
        provider,
        status: "connected",
        storeIdentifier:
          provider === "shopify" ? "acme-payments-demo.myshopify.com" : "acme-payments",
        credentials: demoMetadata({ seeded: "true" }),
        webhookSecret: randomBytes(16).toString("hex"),
        connectedAt: addDays(new Date(), -intBetween(ctx.rng, 10, 60)),
      })
      .returning();

    integrationIds.push(integration.id);
    increment(ctx, "integrations");
  }

  const shopifyId = integrationIds[0];
  if (!shopifyId) {
    return;
  }

  const shopifyPayments = payments
    .filter((payment) => payment.status === "completed")
    .slice(0, 5);

  const orderRows = shopifyPayments.map((payment, index) => ({
    integrationId: shopifyId,
    externalOrderId: `shopify-order-${Date.now()}-${index}`,
    paymentId: payment.id,
    checkoutUrl: `https://acme-payments-demo.myshopify.com/admin/orders/${1000 + index}`,
    createdAt: payment.createdAt,
  }));

  if (ctx.dryRun) {
    increment(ctx, "integration_order_links", orderRows.length);
    return;
  }

  if (orderRows.length > 0) {
    await db.insert(schema.integrationOrderLinks).values(orderRows);
  }
  increment(ctx, "integration_order_links", orderRows.length);
}

async function seedApiKeys(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  for (let i = 0; i < API_KEY_NAMES.length; i += 1) {
    const name = API_KEY_NAMES[i]!;
    const rawKey = `pk_test_${randomBytes(18).toString("base64url")}`;
    const revoked = i === API_KEY_NAMES.length - 1;

    if (ctx.dryRun) {
      increment(ctx, "api_keys");
      continue;
    }

    await db.insert(schema.apiKeys).values({
      organizationId: ctx.organization.id,
      name,
      keyPrefix: `${rawKey.slice(0, 12)}...`,
      keyHash: hashApiKey(rawKey),
      environment: ctx.environment,
      scopes: ["apis.all"],
      lastUsedAt: revoked ? null : addDays(new Date(), -intBetween(ctx.rng, 1, 14)),
      revokedAt: revoked ? addDays(new Date(), -5) : null,
      createdAt: addDays(new Date(), -intBetween(ctx.rng, 20, 120)),
    });
    increment(ctx, "api_keys");
  }
}

async function seedWebhooks(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const endpointIds: string[] = [];

  for (const url of WEBHOOK_URLS) {
    if (ctx.dryRun) {
      endpointIds.push(`dry-${url}`);
      increment(ctx, "webhook_endpoints");
      continue;
    }

    const [endpoint] = await db
      .insert(schema.webhookEndpoints)
      .values({
        organizationId: ctx.organization.id,
        environment: ctx.environment,
        url,
        secret: `whsec_${randomBytes(24).toString("base64url")}`,
        events: [
          "payment.created",
          "payment.completed",
          "payment.failed",
          "payment.expired",
        ],
        enabled: 1,
      })
      .returning();

    endpointIds.push(endpoint.id);
    increment(ctx, "webhook_endpoints");
  }

  const events = [
    "payment.completed",
    "payment.failed",
    "payment.created",
    "payment.expired",
  ] as const;
  const deliveryRows = Array.from({ length: 25 }, (_, index) => {
    const delivered = chance(ctx.rng, 0.78);
    const createdAt = randomDateInRange(
      ctx.rng,
      addDays(new Date(), -ctx.days),
      new Date(),
    );

    return {
      webhookEndpointId: endpointIds[index % endpointIds.length]!,
      event: events[index % events.length]!,
      payload: {
        id: createPublicId("pay"),
        object: "payment",
        demo_seed: "2026-07-30",
      },
      status: delivered ? ("delivered" as const) : ("failed" as const),
      responseStatus: delivered ? 200 : pick(ctx.rng, [400, 404, 500]),
      responseBody: delivered ? '{"ok":true}' : '{"error":"timeout"}',
      attempts: delivered ? 1 : intBetween(ctx.rng, 2, 5),
      lastError: delivered ? null : "Connection timed out",
      createdAt,
      deliveredAt: delivered ? addMinutes(createdAt, 1) : null,
    };
  });

  if (ctx.dryRun) {
    increment(ctx, "webhook_deliveries", deliveryRows.length);
    return;
  }

  await db.insert(schema.webhookDeliveries).values(deliveryRows);
  increment(ctx, "webhook_deliveries", deliveryRows.length);
}

async function seedApiLogs(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const methods = ["GET", "POST", "PATCH", "DELETE"] as const;
  const statusCodes = [200, 201, 400, 401, 404, 422, 500] as const;

  const [apiKey] = ctx.dryRun
    ? [{ id: null }]
    : await db
        .select({ id: schema.apiKeys.id })
        .from(schema.apiKeys)
        .where(eq(schema.apiKeys.organizationId, ctx.organization.id))
        .limit(1);

  const rows = Array.from({ length: 40 }, (_, index) => {
    const createdAt = randomDateInRange(
      ctx.rng,
      addDays(new Date(), -ctx.days),
      new Date(),
    );

    return {
      organizationId: ctx.organization.id,
      environment: ctx.environment,
      apiKeyId: apiKey?.id ?? null,
      method: methods[index % methods.length]!,
      path: pick(ctx.rng, API_LOG_PATHS),
      statusCode: pick(ctx.rng, statusCodes),
      durationMs: intBetween(ctx.rng, 24, 2400),
      createdAt,
    };
  });

  if (ctx.dryRun) {
    increment(ctx, "api_logs", rows.length);
    return;
  }

  await db.insert(schema.apiLogs).values(rows);
  increment(ctx, "api_logs", rows.length);
}

async function seedTeamInvites(
  db: ReturnType<typeof drizzle<typeof schema>>,
  ctx: SeedContext,
) {
  const roles = ["admin", "member", "member"] as const;

  for (let i = 0; i < TEAM_INVITE_EMAILS.length; i += 1) {
    const email = TEAM_INVITE_EMAILS[i]!;

    if (ctx.dryRun) {
      increment(ctx, "organization_invites");
      continue;
    }

    const [existing] = await db
      .select({ id: schema.organizationInvites.id })
      .from(schema.organizationInvites)
      .where(
        and(
          eq(schema.organizationInvites.organizationId, ctx.organization.id),
          eq(schema.organizationInvites.email, email),
        ),
      )
      .limit(1);

    if (existing) {
      continue;
    }

    await db.insert(schema.organizationInvites).values({
      organizationId: ctx.organization.id,
      email,
      role: roles[i]!,
      token: randomBytes(24).toString("base64url"),
      invitedBy: ctx.user.id,
      expiresAt: addDays(new Date(), intBetween(ctx.rng, 3, 14)),
    });
    increment(ctx, "organization_invites");
  }
}

function printSummary(ctx: SeedContext, organization: OrgRow) {
  console.log("\nMarketing demo seed summary");
  console.log(`Organization: ${organization.name} (${organization.id})`);
  console.log(`Environment: ${ctx.environment}`);
  console.log(`Mode: ${ctx.dryRun ? "dry-run" : "insert"}`);
  console.log("Counts:");
  for (const [key, value] of Object.entries(ctx.counts).sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    console.log(`  ${key}: ${value}`);
  }
}

async function main() {
  const options = parseArgs();

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = postgres(process.env.DATABASE_URL, {
    max: 1,
    connect_timeout: 15,
  });
  const db = drizzle(client, { schema });

  try {
    const { user, organization } = await resolveOrganization(
      db,
      options.email,
      options.orgName,
      options.dryRun,
      options.orgId,
    );

    const ctx: SeedContext = {
      rng: createRng(options.seed),
      dryRun: options.dryRun,
      days: Number.isFinite(options.days) ? options.days : 90,
      organization,
      user,
      environment: organization.environment,
      receivingAddress: "",
      merchantAssets: [],
      counts: {},
    };

    console.log(
      `${options.dryRun ? "[dry-run] " : ""}Seeding marketing demo for ${organization.name}`,
    );

    await ensureAssets(db, ctx);
    ctx.merchantAssets = await loadMerchantAssets(db, ctx);

    if (ctx.merchantAssets.length === 0) {
      throw new Error("No enabled merchant settlement assets found");
    }

    console.log(
      `Merchant assets: ${ctx.merchantAssets.map((asset) => asset.asset_code).join(", ")}`,
    );

    ctx.receivingAddress = await ensureReceivingWallet(db, ctx);

    const customers = await seedCustomers(db, ctx);
    const paymentLinks = await seedPaymentLinks(db, ctx);
    const payments = await seedPayments(db, ctx, customers, paymentLinks);

    await seedCheckoutSessions(db, ctx, payments, customers);
    await seedInvoices(db, ctx, customers, payments);
    await seedStellarTransactions(db, ctx, payments);
    await seedIntegrations(db, ctx, payments);
    await seedApiKeys(db, ctx);
    await seedWebhooks(db, ctx);
    await seedApiLogs(db, ctx);
    await seedTeamInvites(db, ctx);

    printSummary(ctx, organization);
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
