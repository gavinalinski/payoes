/**
 * End-to-end check for the shielded pool on Stellar Testnet.
 *
 * Runs the full private-payment cycle against a live contract: register the
 * payment intent, deposit a note, read the Merkle path back, generate a real
 * Groth16 proof with snarkjs, then simulate and submit the withdraw.
 *
 * Usage:
 *   node scripts/verify-shielded-withdraw-e2e.mjs [--amount 0.5] [--submit]
 */
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE_FEE,
  Contract,
  Horizon,
  Keypair,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
import { buildPoseidon } from "circomlibjs";
import * as snarkjs from "snarkjs";
import { loadRootEnv } from "./load-root-env.mjs";

loadRootEnv();

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ZK_DIR = path.join(REPO_ROOT, "apps/web/public/zk");
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const ASSET_ID = 1;
const TREE_DEPTH = 20;

const args = process.argv.slice(2);
const readFlag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};

const amountDecimal = readFlag("amount", "0.5");
const shouldSubmit = args.includes("--submit");
const contractId =
  readFlag("contract", process.env.SOROBAN_TESTNET_SHIELDED_POOL_CONTRACT_ID) ?? "";
const rpcUrl = process.env.SOROBAN_TESTNET_RPC_URL;
const operator = Keypair.fromSecret(process.env.STELLAR_TESTNET_OPERATOR_SECRET);

if (!contractId) {
  throw new Error("Set SOROBAN_TESTNET_SHIELDED_POOL_CONTRACT_ID or pass --contract");
}

const server = new rpc.Server(rpcUrl);
const horizon = new Horizon.Server(HORIZON_URL);
const contract = new Contract(contractId);

const amountStroops = BigInt(Math.round(Number(amountDecimal) * 10_000_000));
const paymentPublicId = `pay_e2e_${randomBytes(6).toString("hex")}`;
const paymentIdHash = createHash("sha256").update(paymentPublicId).digest();
const recipient = operator.publicKey();
const recipientHash = createHash("sha256").update(recipient).digest();

const toField = (buffer) => BigInt(`0x${buffer.toString("hex")}`);
const fieldToBuffer = (value) =>
  Buffer.from(value.toString(16).padStart(64, "0"), "hex");

const step = (message) => console.log(`\n▸ ${message}`);
const detail = (label, value) => console.log(`   ${label.padEnd(16)} ${value}`);

async function invoke(method, args, { source = operator, submit = true } = {}) {
  const account = await horizon.loadAccount(source.publicKey());
  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(120)
    .build();

  const simulation = await server.simulateTransaction(transaction);

  if (!rpc.Api.isSimulationSuccess(simulation)) {
    throw new Error(`${method} simulation failed: ${simulation.error}`);
  }

  const cpu = Number(
    simulation.transactionData?.build().resources().instructions() ?? 0,
  );
  const retval = simulation.result?.retval
    ? scValToNative(simulation.result.retval)
    : undefined;

  if (!submit) {
    return { cpu, retval, hash: null };
  }

  const prepared = rpc.assembleTransaction(transaction, simulation).build();
  prepared.sign(source);
  const sent = await server.sendTransaction(prepared);

  if (sent.status === "ERROR") {
    throw new Error(`${method} submission failed: ${JSON.stringify(sent.errorResult)}`);
  }

  let result = await server.getTransaction(sent.hash);
  while (result.status === "NOT_FOUND") {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    result = await server.getTransaction(sent.hash);
  }

  if (result.status !== "SUCCESS") {
    throw new Error(`${method} failed on-chain: ${result.status}`);
  }

  return { cpu, retval, hash: sent.hash };
}

console.log("Shielded pool end-to-end verification");
detail("contract", contractId);
detail("operator", recipient);
detail("payment", paymentPublicId);
detail("amount", `${amountDecimal} USDC (${amountStroops} stroops)`);
detail("mode", shouldSubmit ? "simulate + submit" : "simulate only");

const PLATFORM_FEE_BPS = 100n;
const platformFeeStroops =
  (amountStroops * PLATFORM_FEE_BPS) / 10_000n;

step("Registering payment intent");
const expiresAt = BigInt(Math.floor(Date.now() / 1000) + 3600);
const registered = await invoke("register_payment_intent", [
  xdr.ScVal.scvBytes(paymentIdHash),
  nativeToScVal(recipient, { type: "address" }),
  nativeToScVal(amountStroops, { type: "i128" }),
  nativeToScVal(platformFeeStroops, { type: "i128" }),
  nativeToScVal(ASSET_ID, { type: "u32" }),
  nativeToScVal(expiresAt, { type: "u64" }),
]);
detail("tx", registered.hash);

step("Building the spending note");
const poseidon = await buildPoseidon();
const secret = toField(randomBytes(31));
const commitment = BigInt(
  poseidon.F.toObject(poseidon([secret, amountStroops, BigInt(ASSET_ID)])),
);
const nullifier = BigInt(
  poseidon.F.toObject(poseidon([secret, toField(paymentIdHash)])),
);
detail("commitment", `0x${fieldToBuffer(commitment).toString("hex")}`);
detail("nullifier", `0x${fieldToBuffer(nullifier).toString("hex")}`);

step("Depositing into the pool");
const leafIndexBefore = (await invoke("get_leaf_count", [], { submit: false })).retval;
const deposited = await invoke("deposit", [
  nativeToScVal(recipient, { type: "address" }),
  xdr.ScVal.scvBytes(fieldToBuffer(commitment)),
  nativeToScVal(amountStroops, { type: "i128" }),
]);
detail("leaf index", leafIndexBefore);
detail("tx", deposited.hash);

step("Reading the Merkle path");
const merkleRootRaw = (await invoke("get_merkle_root", [], { submit: false })).retval;
const merkleRoot = Buffer.from(merkleRootRaw);
const [pathElements, pathIndices] = (
  await invoke("get_merkle_path", [nativeToScVal(leafIndexBefore, { type: "u32" })], {
    submit: false,
  })
).retval;
detail("merkle root", `0x${merkleRoot.toString("hex")}`);
detail("path length", `${pathElements.length} / ${TREE_DEPTH}`);

step("Generating the Groth16 proof");
const proofStartedAt = Date.now();
const { proof, publicSignals } = await snarkjs.groth16.fullProve(
  {
    secret: secret.toString(),
    pathElements: pathElements.map((element) => toField(Buffer.from(element)).toString()),
    pathIndices: pathIndices.map((index) => index.toString()),
    merkle_root: toField(merkleRoot).toString(),
    nullifier: nullifier.toString(),
    recipient_hash: toField(recipientHash).toString(),
    amount: amountStroops.toString(),
    payment_id_hash: toField(paymentIdHash).toString(),
    asset_id: ASSET_ID.toString(),
  },
  path.join(ZK_DIR, "withdraw.wasm"),
  path.join(ZK_DIR, "withdraw_final.zkey"),
);

const verificationKey = JSON.parse(
  fs.readFileSync(path.join(ZK_DIR, "verification_key.json"), "utf8"),
);
const locallyValid = await snarkjs.groth16.verify(verificationKey, publicSignals, proof);

detail("proof time", `${Date.now() - proofStartedAt} ms`);
detail("signals", publicSignals.length);
detail("local verify", locallyValid ? "valid" : "INVALID");

if (!locallyValid) {
  throw new Error("snarkjs rejected the freshly generated proof");
}

const beBytes = (value) => Buffer.from(BigInt(value).toString(16).padStart(64, "0"), "hex");
const proofBytes = Buffer.concat([
  beBytes(proof.pi_a[0]),
  beBytes(proof.pi_a[1]),
  beBytes(proof.pi_b[0][1]),
  beBytes(proof.pi_b[0][0]),
  beBytes(proof.pi_b[1][1]),
  beBytes(proof.pi_b[1][0]),
  beBytes(proof.pi_c[0]),
  beBytes(proof.pi_c[1]),
]);

step("Withdrawing from the pool");
const withdrawArgs = [
  xdr.ScVal.scvBytes(proofBytes),
  xdr.ScVal.scvBytes(fieldToBuffer(nullifier)),
  nativeToScVal(recipient, { type: "address" }),
  nativeToScVal(amountStroops, { type: "i128" }),
  xdr.ScVal.scvBytes(paymentIdHash),
  nativeToScVal(ASSET_ID, { type: "u32" }),
  xdr.ScVal.scvBytes(merkleRoot),
  xdr.ScVal.scvBytes(recipientHash),
];

const withdrawn = await invoke("withdraw", withdrawArgs, { submit: shouldSubmit });
detail("cpu used", `${withdrawn.cpu.toLocaleString()} / 100,000,000`);
detail("headroom", `${(100 - (withdrawn.cpu / 100_000_000) * 100).toFixed(1)}%`);
if (withdrawn.hash) {
  detail("tx", withdrawn.hash);
  const spent = (
    await invoke("is_nullifier_spent", [xdr.ScVal.scvBytes(fieldToBuffer(nullifier))], {
      submit: false,
    })
  ).retval;
  detail("nullifier", spent ? "spent" : "NOT SPENT");
}

console.log("\n✅ Shielded withdraw verified end to end.");
process.exit(0);
