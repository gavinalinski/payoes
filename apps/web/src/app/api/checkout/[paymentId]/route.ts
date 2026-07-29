import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { findAllowedAsset, resolveAllowedAsset } from "@/lib/assets/types";
import { serializePaymentAssets } from "@/lib/assets/serialize";
import { getCheckoutLineItems } from "@/lib/checkout/line-items";
import { getCheckoutInvoiceDetails } from "@/lib/checkout/invoice-details";
import { getCheckoutPaymentLinkContext } from "@/lib/checkout/payment-link-context";
import { isPaymentInProgressStatus } from "@/lib/checkout/payment-state";
import { resolvePaymentForHostedCheckout } from "@/lib/checkout-sessions/service";
import { resolveEscrowDepositAddress } from "@/lib/stellar/escrow/config";
import { db } from "@/lib/db";
import { organizations, type Payment } from "@/lib/db/schema";
import {
  ensurePayablePayment,
  needsPaymentQuoteRefresh,
  refreshPaymentQuote,
} from "@/lib/payments/quote-service";
import {
  formatRefundReasonForCheckout,
  isRetryableFailedPayment,
} from "@/lib/payments/retry";
import {
  buildEscrowClassicDepositTransaction,
  confirmClassicEscrowDeposit,
  detectEscrowDepositForPayment,
  processEscrowSettlement,
  submitClassicEscrowDeposit,
} from "@/lib/payments/settlement/escrow";
import { setPaymentPaidAsset } from "@/lib/payments/service";
import {
  confirmEscrowContractDeposit,
  ensureEscrowPaymentRegisteredForCheckout,
} from "@/lib/soroban/escrow-contract";
import {
  SorobanSetupError,
  toSorobanErrorResponse,
} from "@/lib/soroban/setup-errors";
import { submitSorobanPaymentTransaction } from "@/lib/soroban/payment-router";
import {
  buildShieldedCheckoutResponse,
  completeShieldedWithdrawal,
  assertZkShieldedPayment,
  optInPrivatePayment,
  recordShieldedDeposit,
} from "@/lib/payments/settlement/zk-shielded";
import {
  resolveGrossSettlementAmount,
} from "@/lib/payments/settlement/amounts";
import {
  amountToShieldedStroops,
  hashPaymentPublicId,
  stroopsToDecimalString,
} from "@/lib/zk/shielded-config";
import {
  commitmentToContractBytes,
  proofToContractBytes,
  nullifierToContractBytes,
} from "@/lib/zk/prover";
import {
  buildShieldedDepositTransaction,
  buildShieldedWithdrawTransaction,
  submitShieldedPoolTransaction,
  submitShieldedWithdrawOnChain,
} from "@/lib/soroban/shielded-pool-contract";
import {
  readShieldedMerklePathForPayment,
  readShieldedPoolStateForPayment,
} from "@/lib/zk/pool-state";
import {
  calculateCctpCheckoutQuote,
} from "@/lib/cctp/fee-quote";
import { isCctpChainId } from "@/lib/cctp/chain-registry";
import {
  isCctpPayment,
  recordCctpBurnSubmission,
} from "@/lib/cctp/payment-metadata";
import {
  buildEvmCctpPayment,
  verifyEvmCctpBurn,
} from "@/lib/cctp/adapters/evm-adapter";
import { relayCctpPayment } from "@/lib/cctp/relayer";

const confirmSchema = z.object({
  txHash: z.string().min(1),
});

const paidAssetSchema = z.object({
  asset_code: z.string().min(1),
  issuer_address: z.string().nullable().optional(),
});

const buildTxSchema = z.object({
  action: z.literal("build_transaction"),
  sourcePublicKey: z.string().min(1),
  paid_asset: paidAssetSchema,
});

const submitClassicSchema = z.object({
  action: z.literal("submit_classic"),
  signedXdr: z.string().min(1),
});

const confirmClassicDepositSchema = z.object({
  action: z.literal("confirm_classic_deposit"),
  txHash: z.string().min(1),
});

const submitSorobanSchema = z.object({
  action: z.literal("submit_soroban"),
  signedXdr: z.string().min(1),
});

const confirmEscrowContractSchema = z.object({
  action: z.literal("confirm_escrow_contract"),
  txHash: z.string().min(1),
  payerAddress: z.string().min(1),
});

const cctpQuoteSchema = z.object({
  action: z.literal("cctp_quote"),
  source_chain: z.string().min(1),
  transfer_mode: z.enum(["fast", "standard"]).optional(),
});

const submitCctpBurnSchema = z.object({
  action: z.literal("submit_cctp_burn"),
  source_chain: z.string().min(1),
  burn_tx_hash: z.string().min(1),
  payer_address: z.string().min(1).optional(),
  transfer_mode: z.enum(["fast", "standard"]).optional(),
});

const prepareCctpPaymentSchema = z.object({
  action: z.literal("prepare_cctp_payment"),
  source_chain: z.string().min(1),
  transfer_mode: z.enum(["fast", "standard"]).optional(),
});

const cctpStatusSchema = z.object({
  action: z.literal("cctp_status"),
});

function cctpUsdcUnavailableResponse() {
  return NextResponse.json(
    { error: "Cross-chain payments are only available for USDC." },
    { status: 400 },
  );
}

function paymentAllowsUsdc(payment: Payment) {
  return payment.allowedAssets.some((asset) => asset.asset_code === "USDC");
}

async function resolveCctpUsdcPayment(payment: Payment) {
  const allowedUsdc = payment.allowedAssets.find(
    (asset) => asset.asset_code === "USDC",
  );

  if (!allowedUsdc) {
    return null;
  }

  const canonicalUsdc = resolveAllowedAsset(allowedUsdc, payment.environment);
  if (!payment.pricingCurrency || !payment.pricingAmount) {
    return {
      payment,
      amount: payment.amount,
      asset: canonicalUsdc,
    };
  }

  const refreshed = await refreshPaymentQuote(payment, canonicalUsdc);
  return {
    payment: refreshed.payment,
    amount: refreshed.quote.paid_amount,
    asset: canonicalUsdc,
  };
}

function deprecatedPaymentFlowResponse() {
  return NextResponse.json(
    {
      error: "This payment uses a deprecated flow. Create a new payment to continue.",
      code: "deprecated_payment_flow",
    },
    { status: 410 },
  );
}

function sorobanErrorResponse(error: unknown, status = 400) {
  if (error instanceof SorobanSetupError) {
    return NextResponse.json(error.toJSON(), { status });
  }

  return NextResponse.json(toSorobanErrorResponse(error), { status });
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ paymentId: string }> }
) {
  const { paymentId } = await params;
  const resolved = await resolvePaymentForHostedCheckout(paymentId);

  if (!resolved) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }

  const lastAttemptError = isRetryableFailedPayment(resolved.payment)
    ? formatRefundReasonForCheckout(resolved.payment.refundReason)
    : null;

  const payable = await ensurePayablePayment(resolved.payment);
  const payment = payable.payment;
  const assets = serializePaymentAssets(payment);

  const shieldedMeta = buildShieldedCheckoutResponse(payment);
  const checkoutDepositAddress =
    payment.paymentFlow === "escrow" || payment.paymentFlow === "zk_shielded"
      ? resolveEscrowDepositAddress({
          environment: payment.environment,
          publicId: payment.publicId,
          depositAddress: payment.depositAddress,
        })
      : payment.depositAddress;

  const [organization, items, invoice, paymentLinkContext] = await Promise.all([
    db
      .select({
        name: organizations.name,
        logoUrl: organizations.logoUrl,
        logoInitials: organizations.logoInitials,
      })
      .from(organizations)
      .where(eq(organizations.id, payment.organizationId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    getCheckoutLineItems(payment),
    getCheckoutInvoiceDetails(payment),
    getCheckoutPaymentLinkContext(payment),
  ]);

  const hasPricing = Boolean(
    payment.pricingCurrency && payment.pricingAmount,
  );

  return NextResponse.json({
    payment: {
      id: payment.publicId,
      amount: hasPricing
        ? (payment.quotedPaidAmount ?? null)
        : payment.amount,
      ...assets,
      status: payment.status,
      session_error:
        payment.status === "completed" ? null : (payable.error ?? null),
      last_attempt_error: lastAttemptError,
      description: payment.description,
      environment: payment.environment,
      expires_at: payment.expiresAt,
      quote_expires_at: payment.quoteExpiresAt,
      pricing_currency: payment.pricingCurrency,
      pricing_amount: payment.pricingAmount,
      quoted_paid_amount: payment.quotedPaidAmount,
      quoted_settlement_amount: payment.quotedSettlementAmount,
      quote_rate: payment.quoteRate,
      settlement_quote_rate: payment.settlementQuoteRate,
      source_type: payment.sourceType,
      payment_flow: payment.paymentFlow,
      receiving_address: payment.receivingAddress,
      deposit_address: checkoutDepositAddress,
      memo: payment.memo,
    },
    items,
    merchant: organization,
    invoice,
    merchant_memo: invoice?.memo ?? paymentLinkContext.merchantMemo,
    customer_collection: paymentLinkContext.customerCollection,
    shielded: shieldedMeta,
    cctp:
      payment.metadata?.escrow_deposit_channel === "cctp"
        ? {
            source_chain: payment.metadata.cctp_source_chain,
            phase: payment.metadata.cctp_phase,
          }
        : null,
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ paymentId: string }> }
) {
  const { paymentId } = await params;
  const resolved = await resolvePaymentForHostedCheckout(paymentId);

  if (!resolved) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }

  const body = await request.json();

  if (body.action === "opt_in_private_payment") {
    try {
      const paidAssetInput =
        body.paid_asset &&
        typeof body.paid_asset === "object" &&
        typeof body.paid_asset.asset_code === "string"
          ? {
              asset_code: body.paid_asset.asset_code,
              issuer_address:
                typeof body.paid_asset.issuer_address === "string"
                  ? body.paid_asset.issuer_address.trim() || null
                  : null,
            }
          : undefined;

      const payment = await optInPrivatePayment(resolved.payment, {
        paidAsset: paidAssetInput,
      });
      return NextResponse.json({
        payment_flow: payment.paymentFlow,
        shielded: buildShieldedCheckoutResponse(payment),
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to enable private payment";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  if (body.action === "prepare_shielded_deposit") {
    const payment = resolved.payment;
    if (payment.paymentFlow !== "zk_shielded") {
      return NextResponse.json({ error: "Not a shielded payment" }, { status: 400 });
    }

    const poolState = await readShieldedPoolStateForPayment(payment);
    const amountStroops = amountToShieldedStroops(
      resolveGrossSettlementAmount(payment)
    );

    return NextResponse.json({
      pool_contract_id: payment.shieldedPoolContractId,
      payment_id_hash: hashPaymentPublicId(payment.publicId),
      amount_stroops: amountStroops.toString(),
      asset_id: 1,
      leaf_index: poolState.leafCount,
      merkle_root: poolState.merkleRoot,
      tree_depth: poolState.treeDepth,
      amount_label: stroopsToDecimalString(amountStroops),
    });
  }

  if (body.action === "build_shielded_deposit") {
    const payment = resolved.payment;
    if (payment.paymentFlow !== "zk_shielded") {
      return NextResponse.json({ error: "Not a shielded payment" }, { status: 400 });
    }

    const commitmentHex =
      typeof body.commitment === "string" ? body.commitment : "";
    const payerAddress =
      typeof body.sourcePublicKey === "string" ? body.sourcePublicKey : "";

    if (!commitmentHex || !payerAddress) {
      return NextResponse.json({ error: "Missing commitment or wallet" }, { status: 400 });
    }

    try {
      const xdr = await buildShieldedDepositTransaction({
        payment,
        payerAddress,
        commitment: commitmentToContractBytes(commitmentHex),
      });

      return NextResponse.json({ xdr, payment_type: "shielded_deposit" });
    } catch (error) {
      return sorobanErrorResponse(error);
    }
  }

  if (body.action === "confirm_shielded_deposit") {
    const payment = resolved.payment;
    if (payment.paymentFlow !== "zk_shielded") {
      return NextResponse.json({ error: "Not a shielded payment" }, { status: 400 });
    }

    const txHash = typeof body.tx_hash === "string" ? body.tx_hash : "";
    if (!txHash) {
      return NextResponse.json({ error: "Missing deposit transaction hash" }, { status: 400 });
    }

    const poolState = await readShieldedPoolStateForPayment(payment);
    const leafIndex = Math.max(0, poolState.leafCount - 1);
    const merklePath = await readShieldedMerklePathForPayment(payment, leafIndex);

    await recordShieldedDeposit({
      payment,
      depositTxHash: txHash,
      leafIndex,
      merkleRoot: poolState.merkleRoot,
    });

    return NextResponse.json({
      leaf_index: leafIndex,
      merkle_root: poolState.merkleRoot,
      path_elements: merklePath.pathElements,
      path_indices: merklePath.pathIndices,
    });
  }

  if (body.action === "refresh_shielded_merkle_path") {
    const payment = resolved.payment;
    if (payment.paymentFlow !== "zk_shielded") {
      return NextResponse.json({ error: "Not a shielded payment" }, { status: 400 });
    }

    assertZkShieldedPayment(payment);

    const leafIndex = payment.zkLeafIndex;
    if (leafIndex == null) {
      return NextResponse.json(
        { error: "Deposit is not confirmed yet" },
        { status: 400 }
      );
    }

    const poolState = await readShieldedPoolStateForPayment(payment);
    const merklePath = await readShieldedMerklePathForPayment(payment, leafIndex);

    return NextResponse.json({
      leaf_index: leafIndex,
      merkle_root: poolState.merkleRoot,
      path_elements: merklePath.pathElements,
      path_indices: merklePath.pathIndices,
    });
  }

  if (body.action === "build_shielded_withdraw") {
    const payment = resolved.payment;
    if (payment.paymentFlow !== "zk_shielded") {
      return NextResponse.json({ error: "Not a shielded payment" }, { status: 400 });
    }

    const proofHex = typeof body.proof === "string" ? body.proof : "";
    const nullifierHex = typeof body.nullifier === "string" ? body.nullifier : "";
    const merkleRootHex = typeof body.merkle_root === "string" ? body.merkle_root : "";
    const payerAddress =
      typeof body.sourcePublicKey === "string" ? body.sourcePublicKey : "";

    if (!proofHex || !nullifierHex || !merkleRootHex || !payerAddress) {
      return NextResponse.json({ error: "Missing withdraw payload" }, { status: 400 });
    }

    try {
      const xdr = await buildShieldedWithdrawTransaction({
        payment,
        payerAddress,
        proof: proofToContractBytes(proofHex),
        nullifier: nullifierToContractBytes(nullifierHex),
        merkleRoot: commitmentToContractBytes(merkleRootHex),
      });

      return NextResponse.json({ xdr, payment_type: "shielded_withdraw" });
    } catch (error) {
      return sorobanErrorResponse(error);
    }
  }

  if (body.action === "submit_shielded_withdraw") {
    const payment = resolved.payment;
    if (payment.paymentFlow !== "zk_shielded") {
      return NextResponse.json({ error: "Not a shielded payment" }, { status: 400 });
    }

    assertZkShieldedPayment(payment);

    const nullifier =
      typeof body.nullifier === "string" ? body.nullifier.replace(/^0x/, "") : "";
    const proofHex = typeof body.proof === "string" ? body.proof : "";
    const merkleRootHex =
      typeof body.merkle_root === "string" ? body.merkle_root : "";
    const signedXdr = typeof body.signed_xdr === "string" ? body.signed_xdr : "";
    const txHash = typeof body.tx_hash === "string" ? body.tx_hash : "";

    if (!nullifier) {
      return NextResponse.json({ error: "Missing nullifier" }, { status: 400 });
    }

    if (proofHex) {
      proofToContractBytes(proofHex);
    }

    try {
      let withdrawTxHash = txHash;

      if (proofHex && merkleRootHex) {
        const submission = await submitShieldedWithdrawOnChain({
          payment,
          proof: proofToContractBytes(proofHex),
          nullifier: nullifierToContractBytes(
            nullifier.startsWith("0x") ? nullifier : `0x${nullifier}`
          ),
          merkleRoot: commitmentToContractBytes(merkleRootHex),
        });
        withdrawTxHash = submission.hash ?? "";
      } else if (signedXdr) {
        const submission = await submitShieldedPoolTransaction({
          payment,
          signedXdr,
        });
        withdrawTxHash = submission.hash ?? "";
      }

      if (!withdrawTxHash) {
        return NextResponse.json(
          { error: "Missing withdraw transaction hash" },
          { status: 400 }
        );
      }

      const updated = await completeShieldedWithdrawal({
        payment,
        nullifier,
        withdrawTxHash,
      });

      return NextResponse.json({
        status: updated.status,
        tx_hash: updated.zkWithdrawTxHash,
      });
    } catch (error) {
      return sorobanErrorResponse(error);
    }
  }

  if (body.action === "check_deposit") {
    const payment = resolved.payment;
    const txHash =
      typeof body.tx_hash === "string" && body.tx_hash.trim().length > 0
        ? body.tx_hash.trim()
        : null;

    if (payment.paymentFlow !== "escrow") {
      return deprecatedPaymentFlowResponse();
    }

    if (payment.status === "completed") {
      return NextResponse.json({ status: "completed", detected: true });
    }

    try {
      if (txHash) {
        const confirmed = await confirmClassicEscrowDeposit(payment, txHash);

        if (confirmed.ok) {
          return NextResponse.json({
            status: "completed",
            detected: true,
            tx_hash: confirmed.payment.txHash,
          });
        }

        if ("pending" in confirmed && confirmed.pending) {
          const latest = confirmed.payment;
          if (latest.status === "completed") {
            return NextResponse.json({
              status: "completed",
              detected: true,
              tx_hash: latest.txHash,
            });
          }

          return NextResponse.json(
            {
              status: latest.status,
              detected: true,
              phase: "processing",
            },
            { status: 202 },
          );
        }
      }

      const result = await detectEscrowDepositForPayment(payment);

      if (result.payment.status === "completed") {
        return NextResponse.json({
          status: "completed",
          detected: true,
          tx_hash: result.payment.txHash,
        });
      }

      if (result.payment.status === "refunded") {
        return NextResponse.json({
          status: "refunded",
          detected: true,
        });
      }

      if (isPaymentInProgressStatus(result.payment.status)) {
        return NextResponse.json(
          { status: result.payment.status, detected: true, phase: "processing" },
          { status: 202 },
        );
      }

      if (result.payment.status === "settlement_failed") {
        return NextResponse.json(
          {
            status: "settlement_failed",
            detected: true,
            error:
              "Settlement could not be completed. Please contact the merchant if your funds were not returned.",
          },
          { status: 409 },
        );
      }

      return NextResponse.json({
        status: result.payment.status,
        detected: result.detected,
      });
    } catch (error) {
      return sorobanErrorResponse(error, 502);
    }
  }

  if (body.action === "cctp_status") {
    const parsed = cctpStatusSchema.safeParse(body);
    if (!parsed.success || !isCctpPayment(resolved.payment)) {
      return NextResponse.json(
        { error: "CCTP payment has not been submitted." },
        { status: 400 },
      );
    }

    try {
      const result = await relayCctpPayment(resolved.payment);
      const completed = result.payment.status === "completed";
      return NextResponse.json(
        {
          status: result.payment.status,
          phase: completed ? "completed" : result.status,
          mint_tx_hash:
            "mintTxHash" in result ? result.mintTxHash : undefined,
        },
        { status: completed ? 200 : 202 },
      );
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Unable to complete cross-network payment.",
        },
        { status: 502 },
      );
    }
  }

  const payable = await ensurePayablePayment(resolved.payment);

  if (payable.error) {
    return NextResponse.json({ error: payable.error }, { status: 410 });
  }

  const { payment } = { payment: payable.payment };

  if (body.action === "cctp_quote") {
    const parsed = cctpQuoteSchema.safeParse(body);

    if (!parsed.success || !isCctpChainId(parsed.data.source_chain)) {
      return NextResponse.json({ error: "Invalid CCTP source chain" }, { status: 400 });
    }

    if (!paymentAllowsUsdc(payment)) {
      return cctpUsdcUnavailableResponse();
    }

    const cctpPayment = await resolveCctpUsdcPayment(payment);
    if (!cctpPayment) {
      return NextResponse.json(
        { error: "Payment quote is missing. Try again in a moment." },
        { status: 400 },
      );
    }

    const quote = await calculateCctpCheckoutQuote({
      environment: payment.environment,
      sourceChainId: parsed.data.source_chain,
      paymentAmount: cctpPayment.amount,
      transferMode: parsed.data.transfer_mode,
    });

    return NextResponse.json({ quote });
  }

  if (body.action === "prepare_cctp_payment") {
    const parsed = prepareCctpPaymentSchema.safeParse(body);

    if (
      !parsed.success ||
      !isCctpChainId(parsed.data.source_chain) ||
      parsed.data.source_chain === "stellar"
    ) {
      return NextResponse.json(
        { error: "Invalid CCTP source chain" },
        { status: 400 },
      );
    }

    if (payment.paymentFlow !== "escrow" || !paymentAllowsUsdc(payment)) {
      return cctpUsdcUnavailableResponse();
    }

    const cctpPayment = await resolveCctpUsdcPayment(payment);
    if (!cctpPayment) {
      return NextResponse.json(
        { error: "USDC quote is unavailable. Try again in a moment." },
        { status: 400 },
      );
    }

    const quote = await calculateCctpCheckoutQuote({
      environment: payment.environment,
      sourceChainId: parsed.data.source_chain,
      paymentAmount: cctpPayment.amount,
      transferMode: parsed.data.transfer_mode,
    });
    const destinationAddress = resolveEscrowDepositAddress({
      environment: payment.environment,
      publicId: payment.publicId,
      depositAddress: payment.depositAddress,
    });

    try {
      return NextResponse.json({
        quote,
        payment: buildEvmCctpPayment({
          environment: payment.environment,
          sourceChainId: parsed.data.source_chain,
          destinationAddress,
          quote,
        }),
      });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "This network is not available.",
        },
        { status: 400 },
      );
    }
  }

  if (body.action === "submit_cctp_burn") {
    const parsed = submitCctpBurnSchema.safeParse(body);

    if (!parsed.success || !isCctpChainId(parsed.data.source_chain)) {
      return NextResponse.json({ error: "Invalid CCTP burn submission" }, { status: 400 });
    }

    if (parsed.data.source_chain === "stellar") {
      return NextResponse.json(
        { error: "Use the Stellar payment flow for Stellar network payments." },
        { status: 400 },
      );
    }

    if (!paymentAllowsUsdc(payment)) {
      return cctpUsdcUnavailableResponse();
    }

    const cctpPayment = await resolveCctpUsdcPayment(payment);
    if (!cctpPayment) {
      return NextResponse.json(
        { error: "Payment quote is missing. Try again in a moment." },
        { status: 400 },
      );
    }

    const transferMode = parsed.data.transfer_mode ?? "fast";
    const destinationAddress = resolveEscrowDepositAddress({
      environment: payment.environment,
      publicId: payment.publicId,
      depositAddress: payment.depositAddress,
    });

    let verifiedBurn;
    try {
      verifiedBurn = await verifyEvmCctpBurn({
        environment: payment.environment,
        sourceChainId: parsed.data.source_chain,
        destinationAddress,
        paymentAmount: cctpPayment.amount,
        transferMode,
        burnTxHash: parsed.data.burn_tx_hash,
        payerAddress: parsed.data.payer_address,
      });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Unable to verify the burn transaction.",
        },
        { status: 400 },
      );
    }

    const quote = await calculateCctpCheckoutQuote({
      environment: payment.environment,
      sourceChainId: parsed.data.source_chain,
      paymentAmount: cctpPayment.amount,
      transferMode,
    });
    const quoteForMetadata = {
      ...quote,
      totalBurnAmount: verifiedBurn.totalBurnAmount,
      maxFeeAmount: verifiedBurn.maxFeeAmount,
    };

    const updated = await recordCctpBurnSubmission(cctpPayment.payment, {
      sourceChainId: parsed.data.source_chain,
      burnTxHash: parsed.data.burn_tx_hash,
      payerAddress: parsed.data.payer_address ?? null,
      quote: quoteForMetadata,
    });

    return NextResponse.json(
      {
        status: updated.status,
        phase: "attestation_pending",
        quote: quoteForMetadata,
      },
      { status: 202 },
    );
  }

  if (body.action === "confirm_classic_deposit") {
    const parsed = confirmClassicDepositSchema.safeParse(body);

    if (!parsed.success || payment.paymentFlow !== "escrow") {
      return deprecatedPaymentFlowResponse();
    }

    try {
      const result = await confirmClassicEscrowDeposit(payment, parsed.data.txHash);

      if (result.ok) {
        return NextResponse.json({
          status: result.payment.status,
          tx_hash: result.payment.txHash,
        });
      }

      if ("pending" in result && result.pending) {
        return NextResponse.json(
          {
            status: result.status,
            error: result.error ?? "Deposit is still processing.",
          },
          { status: 202 },
        );
      }

      return NextResponse.json(
        { error: result.error ?? "Unable to confirm deposit" },
        { status: 400 },
      );
    } catch (error) {
      return sorobanErrorResponse(error, 502);
    }
  }

  if (body.action === "confirm_escrow_contract") {
    const parsed = confirmEscrowContractSchema.safeParse(body);

    if (!parsed.success || payment.paymentFlow !== "escrow") {
      return deprecatedPaymentFlowResponse();
    }

    try {
      const depositAmount = payment.quotedPaidAmount ?? payment.amount;
      const result = await confirmEscrowContractDeposit({
        payment,
        txHash: parsed.data.txHash,
        payerAddress: parsed.data.payerAddress,
        amount: depositAmount,
      });

      if (!result.recorded) {
        return NextResponse.json({ status: result.status }, { status: 202 });
      }

      const settled = await processEscrowSettlement(result.payment);

      return NextResponse.json({
        status: settled.status,
        tx_hash: settled.txHash,
      });
    } catch (error) {
      return sorobanErrorResponse(error, 502);
    }
  }

  if (body.action === "submit_classic") {
    const parsed = submitClassicSchema.safeParse(body);

    if (!parsed.success || payment.paymentFlow !== "escrow") {
      return deprecatedPaymentFlowResponse();
    }

    try {
      const result = await submitClassicEscrowDeposit({
        payment,
        signedXdr: parsed.data.signedXdr,
      });

      return NextResponse.json({ tx_hash: result.hash, status: "processing" });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to submit payment";
      return NextResponse.json({ error: message }, { status: 400 });
    }
  }

  if (body.action === "submit_soroban") {
    const parsed = submitSorobanSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if (payment.paymentFlow === "zk_shielded") {
      try {
        const result = await submitShieldedPoolTransaction({
          payment,
          signedXdr: parsed.data.signedXdr,
        });

        return NextResponse.json({ tx_hash: result.hash, status: "processing" });
      } catch (error) {
        return sorobanErrorResponse(error, 400);
      }
    }

    if (payment.paymentFlow !== "escrow") {
      return deprecatedPaymentFlowResponse();
    }

    try {
      const result = await submitSorobanPaymentTransaction({
        payment,
        signedXdr: parsed.data.signedXdr,
      });

      return NextResponse.json({ tx_hash: result.hash, status: "processing" });
    } catch (error) {
      return sorobanErrorResponse(error, 400);
    }
  }

  if (body.action === "build_transaction") {
    const parsed = buildTxSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if (payment.paymentFlow !== "escrow") {
      return deprecatedPaymentFlowResponse();
    }

    const paidAsset = {
      asset_code: parsed.data.paid_asset.asset_code,
      issuer_address: parsed.data.paid_asset.issuer_address?.trim() || null,
    };

    const allowed = payment.allowedAssets ?? [];
    const match = findAllowedAsset(
      allowed,
      paidAsset.asset_code,
      paidAsset.issuer_address,
      payment.environment,
    );

    if (!match) {
      return NextResponse.json(
        { error: "Selected asset is not allowed for this payment" },
        { status: 400 }
      );
    }

    try {
      const canonicalPaidAsset = resolveAllowedAsset(match, payment.environment);
      let activePayment = payment;
      let quoteRefreshHandledRegistration = false;

      const shouldRefreshQuote =
        payment.pricingCurrency &&
        payment.pricingAmount &&
        needsPaymentQuoteRefresh(payment, canonicalPaidAsset);

      if (shouldRefreshQuote) {
        const refreshed = await refreshPaymentQuote(
          payment,
          canonicalPaidAsset,
        );
        activePayment = refreshed.payment;
        quoteRefreshHandledRegistration = true;
      } else {
        activePayment = await setPaymentPaidAsset(payment, canonicalPaidAsset);
      }

      if (activePayment.pricingCurrency && activePayment.pricingAmount) {
        if (!activePayment.quotedPaidAmount) {
          return NextResponse.json(
            { error: "Payment quote is missing. Try again in a moment." },
            { status: 400 }
          );
        }
      }

      const depositAmount = activePayment.quotedPaidAmount ?? activePayment.amount;

      await ensureEscrowPaymentRegisteredForCheckout(activePayment, {
        skipIfQuoteRefreshHandled: quoteRefreshHandledRegistration,
      });
      const classicDeposit = await buildEscrowClassicDepositTransaction({
        payment: activePayment,
        payerAddress: parsed.data.sourcePublicKey,
        amount: depositAmount,
        paidAsset: canonicalPaidAsset,
      });

      return NextResponse.json({
        xdr: classicDeposit.xdr,
        payment_type: "escrow_classic_deposit",
      });
    } catch (error) {
      return sorobanErrorResponse(error);
    }
  }

  const parsed = confirmSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  if (payment.paymentFlow !== "escrow") {
    return deprecatedPaymentFlowResponse();
  }

  return NextResponse.json(
    {
      error:
        "Use confirm_escrow_contract after submitting a Soroban escrow deposit transaction.",
      code: "deprecated_confirmation_flow",
    },
    { status: 410 },
  );
}
