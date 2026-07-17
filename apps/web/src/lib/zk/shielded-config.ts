import { createHash } from "node:crypto";
import type { Organization, Payment } from "@/lib/db/schema";

export const SHIELDED_TREE_DEPTH = 20;

export type ShieldedPoolConfig = {
  rpcUrl: string;
  contractId: string;
  authorizationSignerSecret: string;
};

export function getShieldedPoolConfig(
  environment: Organization["environment"],
  options?: { contractId?: string | null }
): ShieldedPoolConfig {
  const suffix = environment === "production" ? "MAINNET" : "TESTNET";
  const configuredContractId =
    process.env[`SOROBAN_${suffix}_SHIELDED_POOL_CONTRACT_ID`]?.trim() ??
    process.env[`SOROBAN_${suffix}_CONTRACT_ID`]?.trim();
  const contractId = options?.contractId?.trim() || configuredContractId;

  const authorizationSignerSecret =
    process.env[`STELLAR_${suffix}_OPERATOR_SECRET`]?.trim() ?? "";

  const rpcUrl = process.env[`SOROBAN_${suffix}_RPC_URL`]?.trim() ?? "";

  if (!contractId || !authorizationSignerSecret || !rpcUrl) {
    throw new Error(`Shielded pool is not configured for ${environment}`);
  }

  return { rpcUrl, contractId, authorizationSignerSecret };
}

export function resolveShieldedPoolContractId(payment: Payment) {
  const contractId = payment.shieldedPoolContractId?.trim();
  if (contractId) {
    return contractId;
  }

  return getShieldedPoolConfig(payment.environment).contractId;
}

export function getShieldedPoolConfigForPayment(payment: Payment) {
  return getShieldedPoolConfig(payment.environment, {
    contractId: payment.shieldedPoolContractId,
  });
}

export function isShieldedPoolConfigured(environment: Organization["environment"]) {
  try {
    getShieldedPoolConfig(environment);
    return true;
  } catch {
    return false;
  }
}

export function assertPrivatePaymentsAllowed(input: {
  environment: Organization["environment"];
  verificationStatus: Organization["verificationStatus"];
}) {
  if (
    input.environment === "production" &&
    input.verificationStatus !== "verified"
  ) {
    throw new Error(
      "Private payments on mainnet require verified business identity (KYB)"
    );
  }
}

export function hashPaymentPublicId(publicId: string) {
  return createHash("sha256").update(publicId).digest("hex");
}

export function hashPaymentPublicIdBytes(publicId: string) {
  return createHash("sha256").update(publicId).digest();
}

export function hashStellarAddress(address: string) {
  return createHash("sha256").update(address).digest("hex");
}

export function hashStellarAddressField(address: string) {
  return fieldHexFromBuffer(createHash("sha256").update(address).digest());
}

export function amountToShieldedStroops(amount: string) {
  return BigInt(Math.round(Number(amount) * 10_000_000));
}

export function stroopsToDecimalString(stroops: bigint) {
  return (Number(stroops) / 10_000_000).toFixed(7);
}

export function fieldHexFromBuffer(bytes: Buffer) {
  return `0x${bytes.toString("hex").padStart(64, "0")}`;
}

export function fieldHexFromBigInt(value: bigint) {
  return `0x${value.toString(16).padStart(64, "0")}`;
}

export function fieldHexToBuffer(hex: string) {
  return Buffer.from(hex.replace(/^0x/, ""), "hex");
}

export type { SpendingNote } from "@/lib/zk/spending-note-store";
export {
  clearSpendingNote,
  loadSpendingNote,
  saveSpendingNote,
} from "@/lib/zk/spending-note-store";
