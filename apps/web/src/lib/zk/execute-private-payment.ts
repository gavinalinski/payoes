import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import type { AllowedAsset, CheckoutData } from "@/components/checkout/checkout-types";
import { getNetworkPassphrase } from "@/lib/stellar/network";
import { createSpendingNote } from "@/lib/zk/prover";
import { generateWithdrawProofInWorker } from "@/lib/zk/prover-client";
import {
  clearSpendingNote,
  loadSpendingNote,
  saveSpendingNote,
  type SpendingNote,
} from "@/lib/zk/spending-note-store";

export type ShieldedCheckoutMeta = {
  payment_id_hash: string;
  pool_contract_id: string | null;
  recipient_hash: string;
  amount_stroops: string;
  amount_label: string;
};

export type PrivatePaymentStatus =
  | "confirm_wallet"
  | "processing";

const STATUS_MESSAGES: Record<PrivatePaymentStatus, string> = {
  confirm_wallet: "Confirm the transaction in your wallet.",
  processing: "Processing your payment...",
};

type ExecutePrivatePaymentInput = {
  paymentId: string;
  checkout: CheckoutData;
  shielded: ShieldedCheckoutMeta;
  walletAddress: string;
  paidAsset?: AllowedAsset | null;
  onStatus?: (status: PrivatePaymentStatus) => void;
  onOptedIn?: () => void | Promise<void>;
};

async function postCheckout<T extends Record<string, unknown>>(
  paymentId: string,
  body: T,
) {
  const response = await fetch(`/api/checkout/${paymentId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(
      typeof payload.error === "string"
        ? payload.error
        : "Unable to complete private payment",
    );
  }

  return payload;
}

async function optInIfNeeded(input: ExecutePrivatePaymentInput) {
  if (input.checkout.payment.payment_flow === "zk_shielded") {
    return;
  }

  await postCheckout(input.paymentId, {
    action: "opt_in_private_payment",
    ...(input.paidAsset
      ? {
          paid_asset: {
            asset_code: input.paidAsset.asset_code,
            issuer_address: input.paidAsset.issuer_address,
          },
        }
      : {}),
  });

  await input.onOptedIn?.();
}

async function depositToPool(input: ExecutePrivatePaymentInput) {
  input.onStatus?.("confirm_wallet");

  const payload = await postCheckout(input.paymentId, {
    action: "prepare_shielded_deposit",
  });

  const draftNote = await createSpendingNote({
    amount: BigInt(payload.amount_stroops),
    assetId: payload.asset_id,
    paymentIdHash: input.shielded.payment_id_hash,
    leafIndex: payload.leaf_index,
    merkleRoot: payload.merkle_root,
    recipientHash: input.shielded.recipient_hash,
  });

  const buildPayload = await postCheckout(input.paymentId, {
    action: "build_shielded_deposit",
    sourcePublicKey: input.walletAddress,
    commitment: draftNote.commitment,
  });

  const { signedTxXdr } = await StellarWalletsKit.signTransaction(
    buildPayload.xdr,
    {
      networkPassphrase: getNetworkPassphrase(input.checkout.payment.environment),
      address: input.walletAddress,
    },
  );

  const submitPayload = await postCheckout(input.paymentId, {
    action: "submit_soroban",
    signedXdr: signedTxXdr,
  });

  if (!submitPayload.tx_hash) {
    throw new Error("Unable to submit deposit");
  }

  const confirmPayload = await postCheckout(input.paymentId, {
    action: "confirm_shielded_deposit",
    tx_hash: submitPayload.tx_hash,
  });

  const note = await createSpendingNote({
    amount: BigInt(payload.amount_stroops),
    assetId: payload.asset_id,
    paymentIdHash: input.shielded.payment_id_hash,
    leafIndex: confirmPayload.leaf_index,
    merkleRoot: confirmPayload.merkle_root,
    recipientHash: input.shielded.recipient_hash,
    secret: draftNote.secret,
    pathElements: confirmPayload.path_elements,
    pathIndices: confirmPayload.path_indices,
  });

  await saveSpendingNote(input.paymentId, note);
  return note;
}

async function refreshNote(
  paymentId: string,
  note: SpendingNote,
) {
  const refreshPayload = await postCheckout(paymentId, {
    action: "refresh_shielded_merkle_path",
  });

  const refreshedNote: SpendingNote = {
    ...note,
    leafIndex: refreshPayload.leaf_index,
    merkleRoot: refreshPayload.merkle_root,
    pathElements: refreshPayload.path_elements,
    pathIndices: refreshPayload.path_indices,
  };

  await saveSpendingNote(paymentId, refreshedNote);
  return refreshedNote;
}

async function proveAndWithdraw(
  input: ExecutePrivatePaymentInput,
  note: SpendingNote,
) {
  input.onStatus?.("processing");

  const refreshedNote = await refreshNote(input.paymentId, note);
  const proof = await generateWithdrawProofInWorker(refreshedNote);

  const payload = await postCheckout(input.paymentId, {
    action: "submit_shielded_withdraw",
    proof: proof.proof,
    public_signals: proof.publicSignals,
    nullifier: note.nullifier,
    merkle_root: note.merkleRoot,
  });

  if (!payload.tx_hash) {
    throw new Error("Unable to complete private payment");
  }

  return payload.tx_hash as string;
}

export function getPrivatePaymentStatusMessage(status: PrivatePaymentStatus) {
  return STATUS_MESSAGES[status];
}

export async function executePrivatePayment(input: ExecutePrivatePaymentInput) {
  await optInIfNeeded(input);

  const existingNote = await loadSpendingNote(input.paymentId);
  const note = existingNote ?? (await depositToPool(input));

  const txHash = await proveAndWithdraw(input, note);
  await clearSpendingNote(input.paymentId);

  return { txHash };
}
