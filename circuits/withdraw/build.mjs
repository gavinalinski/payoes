import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const artifactsDir = path.join(__dirname, "artifacts");
const circomBin = process.env.CIRCOM_BIN || "circom";
const snarkjsBin = path.join(__dirname, "node_modules", ".bin", "snarkjs");

function run(cmd) {
  console.log(`> ${cmd}`);
  execSync(cmd, { cwd: __dirname, stdio: "inherit" });
}

if (!fs.existsSync(snarkjsBin)) {
  throw new Error("snarkjs is not installed. Run npm install in circuits/withdraw.");
}

fs.mkdirSync(artifactsDir, { recursive: true });

run(`${circomBin} withdraw.circom --r1cs --wasm --sym -o artifacts`);

const wasmSource = path.join(artifactsDir, "withdraw_js", "withdraw.wasm");
const wasmTarget = path.join(artifactsDir, "withdraw.wasm");
if (!fs.existsSync(wasmSource)) {
  throw new Error(`Missing wasm artifact at ${wasmSource}`);
}
fs.copyFileSync(wasmSource, wasmTarget);

const ptau = path.join(artifactsDir, "pot14_final.ptau");
if (!fs.existsSync(ptau)) {
  run(`${snarkjsBin} powersoftau new bn128 14 ${path.join(artifactsDir, "pot14_0000.ptau")} -v`);
  run(`${snarkjsBin} powersoftau contribute ${path.join(artifactsDir, "pot14_0000.ptau")} ${path.join(artifactsDir, "pot14_0001.ptau")} --name="payoes-dev" -v -e="payoes dev setup"`);
  run(`${snarkjsBin} powersoftau prepare phase2 ${path.join(artifactsDir, "pot14_0001.ptau")} ${ptau} -v`);
}

run(`${snarkjsBin} groth16 setup artifacts/withdraw.r1cs ${ptau} ${path.join(artifactsDir, "withdraw_0000.zkey")}`);
run(`${snarkjsBin} zkey contribute ${path.join(artifactsDir, "withdraw_0000.zkey")} ${path.join(artifactsDir, "withdraw_final.zkey")} --name="payoes-dev" -v -e="payoes dev contribute"`);
run(`${snarkjsBin} zkey export verificationkey ${path.join(artifactsDir, "withdraw_final.zkey")} ${path.join(artifactsDir, "verification_key.json")}`);

console.log("Circuit artifacts written to circuits/withdraw/artifacts/");
