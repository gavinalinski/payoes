import { randomBytes } from "node:crypto";
import { buildPoseidon } from "circomlibjs";
import type { SpendingNote } from "./shielded-config";
import {
  fieldHexFromBigInt,
  fieldHexToBuffer,
  hashPaymentPublicId,
} from "./shielded-config";

let poseidonPromise: ReturnType<typeof buildPoseidon> | null = null;

async function getPoseidon() {
  if (!poseidonPromise) {
    poseidonPromise = buildPoseidon();
  }
  return poseidonPromise;
}

function bytesToField(bytes: Buffer) {
  return BigInt(`0x${bytes.toString("hex")}`);
}

function fieldToHex(value: bigint) {
  return fieldHexFromBigInt(value);
}

export async function createSpendingNote(input: {
  amount: bigint;
  assetId: number;
  paymentIdHash: string;
  leafIndex: number;
  merkleRoot: string;
  recipientHash: string;
  pathElements?: string[];
  pathIndices?: number[];
  secret?: string;
}) {
  const poseidon = await getPoseidon();
  const secret = input.secret
    ? bytesToField(Buffer.from(input.secret.replace(/^0x/, ""), "hex"))
    : bytesToField(randomBytes(31));

  const paymentHashField = bytesToField(
    Buffer.from(input.paymentIdHash.replace(/^0x/, ""), "hex")
  );

  const commitment = poseidon.F.toObject(
    poseidon([secret, input.amount, BigInt(input.assetId)])
  );
  const nullifier = poseidon.F.toObject(
    poseidon([secret, paymentHashField])
  );

  const note: SpendingNote = {
    secret: fieldToHex(secret),
    commitment: fieldToHex(BigInt(commitment)),
    nullifier: fieldToHex(BigInt(nullifier)),
    amount: input.amount.toString(),
    assetId: input.assetId,
    paymentIdHash: input.paymentIdHash,
    leafIndex: input.leafIndex,
    merkleRoot: input.merkleRoot,
    recipientHash: input.recipientHash,
    pathElements: input.pathElements ?? [],
    pathIndices: input.pathIndices ?? [],
  };

  return note;
}

export type WithdrawProof = {
  proof: string;
  publicSignals: string[];
};

const ZK_ARTIFACT_BASE = "/zk";

async function loadProverArtifacts() {
  const snarkjs = await import("snarkjs");
  const wasmResponse = await fetch(`${ZK_ARTIFACT_BASE}/withdraw.wasm`);
  const zkeyResponse = await fetch(`${ZK_ARTIFACT_BASE}/withdraw_final.zkey`);

  if (!wasmResponse.ok || !zkeyResponse.ok) {
    throw new Error(
      "ZK circuit artifacts are missing. Run ./scripts/sync-zk-artifacts.sh to build and copy artifacts to apps/web/public/zk/."
    );
  }

  return {
    snarkjs,
    wasm: new Uint8Array(await wasmResponse.arrayBuffer()),
    zkey: new Uint8Array(await zkeyResponse.arrayBuffer()),
  };
}

export async function generateWithdrawProof(note: SpendingNote): Promise<WithdrawProof> {
  if (!note.pathElements.length || !note.pathIndices.length) {
    throw new Error("Merkle path is required before generating a withdraw proof");
  }

  const { snarkjs, wasm, zkey } = await loadProverArtifacts();
  const secret = bytesToField(fieldHexToBuffer(note.secret));
  const amount = BigInt(note.amount);
  const assetId = BigInt(note.assetId);
  const merkleRoot = bytesToField(fieldHexToBuffer(note.merkleRoot));
  const nullifier = bytesToField(fieldHexToBuffer(note.nullifier));
  const recipientHash = bytesToField(
    Buffer.from(note.recipientHash.replace(/^0x/, ""), "hex")
  );
  const paymentIdHash = bytesToField(
    Buffer.from(note.paymentIdHash.replace(/^0x/, ""), "hex")
  );

  const input = {
    secret: secret.toString(),
    pathElements: note.pathElements.map((value) =>
      bytesToField(fieldHexToBuffer(value)).toString()
    ),
    pathIndices: note.pathIndices.map((value) => value.toString()),
    merkle_root: merkleRoot.toString(),
    nullifier: nullifier.toString(),
    recipient_hash: recipientHash.toString(),
    amount: amount.toString(),
    payment_id_hash: paymentIdHash.toString(),
    asset_id: assetId.toString(),
  };

  const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, wasm, zkey);

  const vkResponse = await fetch(`${ZK_ARTIFACT_BASE}/verification_key.json`);
  if (!vkResponse.ok) {
    throw new Error("ZK verification key is missing from /zk/verification_key.json");
  }
  const verificationKey = await vkResponse.json();
  const valid = await snarkjs.groth16.verify(verificationKey, publicSignals, proof);
  if (!valid) {
    throw new Error(
      "Withdraw proof failed local verification. Refresh the checkout page and try again."
    );
  }

  return {
    proof: serializeGroth16Proof(proof),
    publicSignals,
  };
}

function decimalToBeBytes(value: string) {
  const bigint = BigInt(value);
  const hex = bigint.toString(16).padStart(64, "0");
  if (hex.length > 64) {
    throw new Error("Field element does not fit in 32 bytes");
  }
  return Buffer.from(hex, "hex");
}

function serializeG1FromSnarkjs(point: string[]) {
  if (point.length < 2) {
    throw new Error("Invalid G1 point from snarkjs");
  }

  return Buffer.concat([decimalToBeBytes(point[0]), decimalToBeBytes(point[1])]);
}

function serializeG2FromSnarkjs(piB: string[][]) {
  if (piB.length < 2 || piB[0].length < 2 || piB[1].length < 2) {
    throw new Error("Invalid G2 point from snarkjs");
  }

  const xC0 = decimalToBeBytes(piB[0][0]);
  const xC1 = decimalToBeBytes(piB[0][1]);
  const yC0 = decimalToBeBytes(piB[1][0]);
  const yC1 = decimalToBeBytes(piB[1][1]);

  // snarkjs emits [c0, c1]; Soroban BN254 expects c1 || c0 (high-degree first).
  return Buffer.concat([xC1, xC0, yC1, yC0]);
}

export function serializeGroth16Proof(proof: {
  pi_a: string[];
  pi_b: string[][];
  pi_c: string[];
}) {
  const piA = serializeG1FromSnarkjs(proof.pi_a);
  const piB = serializeG2FromSnarkjs(proof.pi_b);
  const piC = serializeG1FromSnarkjs(proof.pi_c);

  if (piA.length !== 64 || piB.length !== 128 || piC.length !== 64) {
    throw new Error("Invalid Groth16 proof point size");
  }

  return `0x${Buffer.concat([piA, piB, piC]).toString("hex")}`;
}

export function proofToContractBytes(proofHex: string) {
  const hex = proofHex.replace(/^0x/, "").slice(0, 512);
  const buffer = Buffer.alloc(256);
  Buffer.from(hex, "hex").copy(buffer);
  return buffer;
}

export function nullifierToContractBytes(nullifierHex: string) {
  const buffer = Buffer.alloc(32);
  fieldHexToBuffer(nullifierHex).copy(buffer, 32 - fieldHexToBuffer(nullifierHex).length);
  return buffer;
}

export function commitmentToContractBytes(commitmentHex: string) {
  return nullifierToContractBytes(commitmentHex);
}

export function hashPaymentIdForCircuit(publicId: string) {
  return hashPaymentPublicId(publicId);
}
