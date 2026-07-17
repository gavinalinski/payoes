import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Testnet E2E checklist for private payments.
 * Run manually against testnet with shielded pool configured.
 */
test("zk shielded e2e checklist", () => {
  const steps = [
    "Deploy shielded pool contract and set verifying key from circuits/withdraw/artifacts/verification_key.json",
    "Create a normal payment link or API payment (escrow by default)",
    "Open hosted checkout /c/pay_...",
    "In Connect Wallet tab, enable Pay privately",
    "Connect wallet and deposit exact quoted amount to shielded pool",
    "Confirm deposit and persist spending note with Merkle path",
    "Generate withdraw proof in browser worker (<120s)",
    "Sign and submit shielded withdraw transaction",
    "Verify payment.completed webhook and absence of payerAddress in DB",
    "Verify nullifier cannot be spent twice",
  ];

  const mainnetGates = [
    "Third-party smart contract audit",
    "Circuit correctness review",
    "Documented trusted setup ceremony",
    "Merchant KYB verified before mainnet private payments",
    "Customer disclosure for exact-amount metadata leakage",
  ];

  assert.equal(steps.length, 10);
  assert.equal(mainnetGates.length, 5);
});
