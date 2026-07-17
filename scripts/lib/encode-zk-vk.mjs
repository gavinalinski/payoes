import fs from "node:fs";

const vkPath = process.argv[2];
if (!vkPath) {
  console.error("Usage: node encode-zk-vk.mjs <verification_key.json>");
  process.exit(1);
}

const vk = JSON.parse(fs.readFileSync(vkPath, "utf8"));

function fqToBytes(value) {
  const bigint = BigInt(value);
  const hex = bigint.toString(16).padStart(64, "0");
  return Buffer.from(hex, "hex");
}

function g1ToHex(point) {
  const bytes = Buffer.concat([fqToBytes(point[0]), fqToBytes(point[1])]);
  return bytes.toString("hex");
}

function g2ToHex(point) {
  const bytes = Buffer.concat([
    fqToBytes(point[0][1]),
    fqToBytes(point[0][0]),
    fqToBytes(point[1][1]),
    fqToBytes(point[1][0]),
  ]);
  return bytes.toString("hex");
}

const output = {
  alpha_g1: g1ToHex(vk.vk_alpha_1),
  beta_g2: g2ToHex(vk.vk_beta_2),
  gamma_g2: g2ToHex(vk.vk_gamma_2),
  delta_g2: g2ToHex(vk.vk_delta_2),
  ic: vk.IC.map((point) => g1ToHex(point)),
};

process.stdout.write(JSON.stringify(output));
