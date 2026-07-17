import {
  Contract,
  Horizon,
  Keypair,
  nativeToScVal,
  rpc,
  scValToNative,
  TransactionBuilder,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import { getHorizonUrl, getNetworkPassphrase } from "@/lib/stellar/network";
import type { Organization, Payment } from "@/lib/db/schema";
import {
  getShieldedPoolConfig,
} from "@/lib/zk/shielded-config";

export type ShieldedPoolState = {
  merkleRoot: string;
  leafCount: number;
  treeDepth: number;
};

export type ShieldedMerklePath = {
  pathElements: string[];
  pathIndices: number[];
};

function bytesToHex(value: Buffer | Uint8Array) {
  return `0x${Buffer.from(value).toString("hex")}`;
}

async function simulateContractCall(
  environment: Organization["environment"],
  build: (contract: Contract) => ReturnType<Contract["call"]>,
  options?: { contractId?: string | null }
) {
  const config = getShieldedPoolConfig(environment, {
    contractId: options?.contractId,
  });
  const server = new rpc.Server(config.rpcUrl);
  const signer = Keypair.fromSecret(config.authorizationSignerSecret);
  const horizon = new Horizon.Server(getHorizonUrl(environment));
  const account = await horizon.loadAccount(signer.publicKey());
  const contract = new Contract(config.contractId);

  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: getNetworkPassphrase(environment),
  })
    .addOperation(build(contract))
    .setTimeout(60)
    .build();

  const simulation = await server.simulateTransaction(transaction);
  if (!rpc.Api.isSimulationSuccess(simulation)) {
    throw new Error("Unable to read shielded pool state");
  }

  return simulation;
}

export async function readShieldedPoolState(
  environment: Organization["environment"],
  options?: { contractId?: string | null }
): Promise<ShieldedPoolState> {
  const rootSimulation = await simulateContractCall(
    environment,
    (contract) => contract.call("get_merkle_root"),
    options
  );
  const countSimulation = await simulateContractCall(
    environment,
    (contract) => contract.call("get_leaf_count"),
    options
  );
  const depthSimulation = await simulateContractCall(
    environment,
    (contract) => contract.call("get_tree_depth"),
    options
  );

  const merkleRoot = scValToNative(
    rootSimulation.result?.retval ?? (() => {
      throw new Error("Missing merkle root");
    })()
  ) as Buffer;
  const leafCount = Number(
    scValToNative(
      countSimulation.result?.retval ?? (() => {
        throw new Error("Missing leaf count");
      })()
    )
  );
  const treeDepth = Number(
    scValToNative(
      depthSimulation.result?.retval ?? (() => {
        throw new Error("Missing tree depth");
      })()
    )
  );

  return {
    merkleRoot: bytesToHex(merkleRoot),
    leafCount,
    treeDepth,
  };
}

export async function readShieldedPoolStateForPayment(
  payment: Payment
): Promise<ShieldedPoolState> {
  return readShieldedPoolState(payment.environment, {
    contractId: payment.shieldedPoolContractId,
  });
}

export async function readShieldedMerklePath(
  environment: Organization["environment"],
  leafIndex: number,
  options?: { contractId?: string | null }
): Promise<ShieldedMerklePath> {
  const simulation = await simulateContractCall(
    environment,
    (contract) =>
      contract.call("get_merkle_path", nativeToScVal(leafIndex, { type: "u32" })),
    options
  );

  const tuple = scValToNative(
    simulation.result?.retval ?? (() => {
      throw new Error("Missing merkle path");
    })()
  ) as [Buffer[], number[]];

  return {
    pathElements: tuple[0].map((value) => bytesToHex(value)),
    pathIndices: tuple[1].map((value) => Number(value)),
  };
}

export async function readShieldedMerklePathForPayment(
  payment: Payment,
  leafIndex: number
): Promise<ShieldedMerklePath> {
  return readShieldedMerklePath(payment.environment, leafIndex, {
    contractId: payment.shieldedPoolContractId,
  });
}
