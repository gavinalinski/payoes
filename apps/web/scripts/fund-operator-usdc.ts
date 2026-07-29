/**
 * Swap testnet XLM → USDC on the operator account via Stellar DEX path payment.
 * Use when Circle/acachete faucets are unavailable or rate-limited.
 *
 * Usage:
 *   STELLAR_TESTNET_OPERATOR_SECRET=... STELLAR_TESTNET_USDC_ISSUER=... \
 *     npx tsx scripts/fund-operator-usdc.ts [xlm_amount_to_swap]
 */
import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const HORIZON_URL = "https://horizon-testnet.stellar.org";
const RESERVE_XLM = 500;
const DEFAULT_SWAP_XLM = 2000;

function horizonAsset(node: {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
}) {
  if (node.asset_type === "native") {
    return Asset.native();
  }

  if (!node.asset_code || !node.asset_issuer) {
    throw new Error("Invalid path node from Horizon");
  }

  return new Asset(node.asset_code, node.asset_issuer);
}

async function main() {
  const secret = process.env.STELLAR_TESTNET_OPERATOR_SECRET?.trim();
  const usdcIssuer = process.env.STELLAR_TESTNET_USDC_ISSUER?.trim();

  if (!secret || !usdcIssuer) {
    throw new Error(
      "Set STELLAR_TESTNET_OPERATOR_SECRET and STELLAR_TESTNET_USDC_ISSUER",
    );
  }

  const keypair = Keypair.fromSecret(secret);
  const publicKey = keypair.publicKey();
  const usdc = new Asset("USDC", usdcIssuer);
  const server = new Horizon.Server(HORIZON_URL);

  const account = await server.loadAccount(publicKey);
  const native = account.balances.find((b) => b.asset_type === "native");
  const usdcBefore = account.balances.find(
    (b) =>
      (b.asset_type === "credit_alphanum4" ||
        b.asset_type === "credit_alphanum12") &&
      b.asset_code === "USDC" &&
      b.asset_issuer === usdcIssuer,
  );

  if (!native) {
    throw new Error("Operator account has no XLM balance");
  }

  if (!usdcBefore) {
    throw new Error("Operator account has no USDC trustline");
  }

  const availableXlm = Number(native.balance);
  const requestedSwap = Number(process.argv[2] ?? DEFAULT_SWAP_XLM);
  const maxSwap = Math.max(0, availableXlm - RESERVE_XLM);
  const sendAmount = Math.min(
    Number.isFinite(requestedSwap) && requestedSwap > 0
      ? requestedSwap
      : DEFAULT_SWAP_XLM,
    maxSwap,
  ).toFixed(7);

  if (Number(sendAmount) <= 0) {
    throw new Error(
      `Not enough XLM to swap (balance ${availableXlm}, reserve ${RESERVE_XLM})`,
    );
  }

  console.log(`Operator: ${publicKey}`);
  console.log(`XLM before: ${native.balance}`);
  console.log(`USDC before: ${usdcBefore.balance}`);
  console.log(`Swapping ${sendAmount} XLM → USDC via DEX path payment...`);

  const paths = await server
    .strictSendPaths(Asset.native(), sendAmount, [usdc])
    .call();

  if (!paths.records.length) {
    throw new Error("No XLM→USDC path available on testnet DEX");
  }

  const best = paths.records[0] as {
    destination_amount: string;
    path?: Array<{
      asset_type: string;
      asset_code?: string;
      asset_issuer?: string;
    }>;
  };

  console.log(
    `Best quote: ${sendAmount} XLM → ${best.destination_amount} USDC`,
  );
  if (best.path?.length) {
    console.log(
      `Path: XLM → ${best.path.map((n) => n.asset_code ?? "XLM").join(" → ")} → USDC`,
    );
  }

  const freshAccount = await server.loadAccount(publicKey);
  const transaction = new TransactionBuilder(freshAccount, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.pathPaymentStrictSend({
        sendAsset: Asset.native(),
        sendAmount,
        destination: publicKey,
        destAsset: usdc,
        destMin: best.destination_amount,
        path: (best.path ?? []).map(horizonAsset),
      }),
    )
    .setTimeout(60)
    .build();

  transaction.sign(keypair);
  const result = await server.submitTransaction(transaction);

  const updated = await server.loadAccount(publicKey);
  const nativeAfter = updated.balances.find((b) => b.asset_type === "native");
  const usdcAfter = updated.balances.find(
    (b) =>
      (b.asset_type === "credit_alphanum4" ||
        b.asset_type === "credit_alphanum12") &&
      b.asset_code === "USDC" &&
      b.asset_issuer === usdcIssuer,
  );

  console.log(`\nSuccess: https://stellar.expert/explorer/testnet/tx/${result.hash}`);
  console.log(`XLM after: ${nativeAfter?.balance ?? "?"}`);
  console.log(`USDC after: ${usdcAfter?.balance ?? "?"}`);
}

main().catch((error) => {
  const extras = (error as { response?: { data?: unknown } })?.response?.data;
  if (extras) {
    console.error(JSON.stringify(extras, null, 2));
  }
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
