import { db } from "../src/lib/db";
import { payments } from "../src/lib/db/schema";
import { eq } from "drizzle-orm";
import { getEscrowConfig } from "../src/lib/stellar/escrow/config";
import {
  diagnoseCrossAssetSettlement,
  type CrossAssetSettlementDiagnosis,
} from "../src/lib/payments/settlement/diagnose-cross-asset";

const paymentId = process.argv[2] ?? "pay_neObySxMeFiixVDT";

function printSection(title: string) {
  console.log(`\n=== ${title} ===`);
}

function printDiagnosis(diagnosis: CrossAssetSettlementDiagnosis) {
  printSection("Settlement amounts");
  console.log(`Merchant settlement target: ${diagnosis.merchantSettlementAmount}`);
  console.log(`Send max (with slippage buffer): ${diagnosis.sendMax}`);

  printSection("Operator balances");
  console.log(`Paid asset balance: ${diagnosis.operatorBalances.paidAsset}`);
  console.log(
    `Settlement asset balance: ${diagnosis.operatorBalances.settlementAsset}`,
  );

  printSection("Path payment (XLM -> USDC)");
  console.log(`Available: ${diagnosis.pathPayment.available ? "yes" : "no"}`);
  if (diagnosis.pathPayment.bestSourceAmount) {
    console.log(`Best source amount: ${diagnosis.pathPayment.bestSourceAmount} XLM`);
  }
  if (diagnosis.pathPayment.path.length > 0) {
    console.log(`Path: ${diagnosis.pathPayment.path.join(" -> ")}`);
  }
  if (diagnosis.pathPayment.error) {
    console.log(`Error: ${diagnosis.pathPayment.error}`);
  }

  printSection("Path payment build (dry run)");
  console.log(`Build ok: ${diagnosis.pathBuild.ok ? "yes" : "no"}`);
  if (diagnosis.pathBuild.error) {
    console.log(`Build error: ${diagnosis.pathBuild.error}`);
  }

  printSection("Direct USDC settlement");
  console.log(`Possible: ${diagnosis.directSettlement.possible ? "yes" : "no"}`);
  if (diagnosis.directSettlement.reason) {
    console.log(`Reason: ${diagnosis.directSettlement.reason}`);
  }

  printSection("Expected outcome");
  console.log(`Outcome: ${diagnosis.expectedOutcome}`);
  console.log(diagnosis.summary);
}

async function main() {
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.publicId, paymentId))
    .limit(1);

  const payment = rows[0];

  if (!payment) {
    throw new Error(`Payment not found: ${paymentId}`);
  }

  if (!payment.paidAsset || !payment.receivedAmount || !payment.receivingAddress) {
    throw new Error("Payment is missing paid asset, received amount, or merchant address");
  }

  const escrow = getEscrowConfig(payment.environment);

  printSection(`Payment ${payment.publicId}`);
  console.log(`Status: ${payment.status}`);
  console.log(`Environment: ${payment.environment}`);
  console.log(
    `Paid: ${payment.receivedAmount} ${payment.paidAsset} -> settlement target ${payment.settlementAsset}`,
  );
  console.log(`Quoted settlement: ${payment.quotedSettlementAmount ?? "-"}`);
  console.log(`Merchant settlement amount (DB): ${payment.merchantSettlementAmount ?? "-"}`);
  console.log(`Operator: ${escrow.publicKey}`);
  console.log(`Merchant wallet: ${payment.receivingAddress}`);

  const diagnosis = await diagnoseCrossAssetSettlement({
    environment: payment.environment,
    operatorPublicKey: escrow.publicKey,
    merchantAddress: payment.receivingAddress,
    paidAsset: {
      asset_code: payment.paidAsset,
      issuer_address: payment.paidAssetIssuer,
    },
    receivedAmount: payment.receivedAmount,
    settlementAsset: {
      asset_code: payment.settlementAsset,
      issuer_address: payment.settlementAssetIssuer,
    },
    quotedSettlementAmount: payment.quotedSettlementAmount,
    merchantSettlementAmount: payment.merchantSettlementAmount,
  });

  printDiagnosis(diagnosis);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
