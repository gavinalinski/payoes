import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  amountToShieldedStroops,
  hashPaymentPublicId,
  hashStellarAddress,
  stroopsToDecimalString,
} from "./shielded-config";
import { proofToContractBytes, serializeGroth16Proof } from "./prover";

test("hashPaymentPublicId is deterministic", () => {
  const a = hashPaymentPublicId("pay_abc");
  const b = hashPaymentPublicId("pay_abc");
  assert.equal(a, b);
  assert.equal(a, createHash("sha256").update("pay_abc").digest("hex"));
});

test("amountToShieldedStroops uses exact invoice amounts", () => {
  assert.equal(amountToShieldedStroops("10.5"), 105_000_000n);
  assert.equal(amountToShieldedStroops("37.4821"), 374_821_000n);
});

test("stroopsToDecimalString formats settlement amounts", () => {
  assert.equal(stroopsToDecimalString(105_000_000n), "10.5000000");
});

test("hashStellarAddress hashes strkey input", () => {
  const hash = hashStellarAddress("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF");
  assert.equal(hash.length, 64);
});

test("proofToContractBytes returns 256-byte payload", () => {
  const bytes = proofToContractBytes(`0x${"ab".repeat(256)}`);
  assert.equal(bytes.length, 256);
});

test("serializeGroth16Proof matches Soroban BN254 layout", () => {
  const proofHex = serializeGroth16Proof({
    pi_a: ["1", "2", "1"],
    pi_b: [
      ["3", "4"],
      ["5", "6"],
      ["1", "0"],
    ],
    pi_c: ["7", "8", "1"],
  });
  const bytes = proofToContractBytes(proofHex);

  assert.equal(bytes.length, 256);
  assert.equal(bytes[31], 1);
  assert.equal(bytes[63], 2);
  assert.equal(bytes[95], 4);
  assert.equal(bytes[127], 3);
  assert.equal(bytes[159], 6);
  assert.equal(bytes[191], 5);
  assert.equal(bytes[223], 7);
  assert.equal(bytes[255], 8);
});
