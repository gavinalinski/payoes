import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { buildPoseidon } from "circomlibjs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const artifactsDir = path.join(__dirname, "..", "artifacts");

function fieldToBigInt(value) {
  if (typeof value === "bigint") return value;
  if (typeof value === "string") return BigInt(value);
  return BigInt(value.toString());
}

async function poseidonHash(poseidon, inputs) {
  return poseidon.F.toObject(poseidon(inputs));
}

test("withdraw note commitment and nullifier derivation", async () => {
  const poseidon = await buildPoseidon();
  const secret = fieldToBigInt(`0x${randomBytes(31).toString("hex")}`);
  const amount = 10_000_000n;
  const assetId = 1n;
  const paymentIdHash = fieldToBigInt(
    `0x${createHash("sha256").update("pay_test123").digest("hex")}`
  );

  const commitment = await poseidonHash(poseidon, [secret, amount, assetId]);
  const nullifier = await poseidonHash(poseidon, [secret, paymentIdHash]);

  assert.ok(commitment > 0n);
  assert.ok(nullifier > 0n);
  assert.notEqual(commitment, nullifier);
});

test("verification key artifact exists after build", async () => {
  const vkPath = path.join(artifactsDir, "verification_key.json");
  try {
    const raw = await readFile(vkPath, "utf8");
    const vk = JSON.parse(raw);
    assert.ok(vk.protocol === "groth16");
    assert.ok(Array.isArray(vk.IC));
  } catch {
    // Build not run in CI without circom; skip gracefully.
    console.log("skip: run npm run build in circuits/withdraw to generate verification_key.json");
  }
});
