import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
} from "viem";
import { mnemonicToAccount } from "viem/accounts";

const recipient = "0x0C24A9a28A7AD81651efa2c82fCB56831f7598dE" as const;
const mnemonic = "test test test test test test test test test test test junk";
const donors = [0, 1].map((index) =>
  mnemonicToAccount(mnemonic, { addressIndex: index }),
);

const chains = [
  {
    name: "Base Sepolia",
    rpc: "https://sepolia.base.org",
    chainId: 84532,
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as const,
    target: 19_000_000n,
  },
  {
    name: "Ethereum Sepolia",
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    chainId: 11155111,
    usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238" as const,
    target: 25_000_000n,
  },
  {
    name: "OP Sepolia",
    rpc: "https://sepolia.optimism.io",
    chainId: 11155420,
    usdc: "0x5fd84259d66Cd46123540766Be93DFE6D43130D7" as const,
    target: 900_000n,
  },
] as const;

const abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to,uint256 amount) returns (bool)",
]);

async function main() {
  for (const chain of chains) {
    const publicClient = createPublicClient({
      transport: http(chain.rpc),
    });
    let sent = false;

    for (const donor of donors) {
      try {
        const balance = await publicClient.readContract({
          address: chain.usdc,
          abi,
          functionName: "balanceOf",
          args: [donor.address],
        });
        const sendAmount =
          balance < chain.target
            ? balance > 100_000n
              ? balance - 10_000n
              : 0n
            : chain.target;

        if (sendAmount <= 0n) {
          console.log(
            `${chain.name}: skip ${donor.address} balance=${balance.toString()}`,
          );
          continue;
        }

        const walletClient = createWalletClient({
          account: donor,
          transport: http(chain.rpc),
          chain: {
            id: chain.chainId,
            name: chain.name,
            nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
            rpcUrls: { default: { http: [chain.rpc] } },
          },
        });
        const hash = await walletClient.writeContract({
          address: chain.usdc,
          abi,
          functionName: "transfer",
          args: [recipient, sendAmount],
        });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        console.log(
          `${chain.name}: sent ${sendAmount.toString()} from ${donor.address} tx=${hash} status=${receipt.status}`,
        );
        sent = true;
        break;
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Unknown transfer error";
        console.log(`${chain.name}: donor ${donor.address} failed: ${message}`);
      }
    }

    if (!sent) {
      console.log(`${chain.name}: no donor could fund`);
    }

    const recipientBalance = await publicClient.readContract({
      address: chain.usdc,
      abi,
      functionName: "balanceOf",
      args: [recipient],
    });
    console.log(
      `${chain.name}: recipient balance now ${recipientBalance.toString()}\n`,
    );
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
