import type { SpendingNote } from "./shielded-config";
import { generateWithdrawProof } from "./prover";

export type ProverWorkerRequest =
  | { type: "generate_withdraw_proof"; note: SpendingNote }
  | { type: "ping" };

export type ProverWorkerResponse =
  | { type: "withdraw_proof"; proof: Awaited<ReturnType<typeof generateWithdrawProof>> }
  | { type: "pong" }
  | { type: "error"; message: string };

self.onmessage = async (event: MessageEvent<ProverWorkerRequest>) => {
  try {
    if (event.data.type === "ping") {
      const response: ProverWorkerResponse = { type: "pong" };
      self.postMessage(response);
      return;
    }

    if (event.data.type === "generate_withdraw_proof") {
      const proof = await generateWithdrawProof(event.data.note);
      const response: ProverWorkerResponse = { type: "withdraw_proof", proof };
      self.postMessage(response);
      return;
    }

    throw new Error("Unknown prover worker request");
  } catch (error) {
    const response: ProverWorkerResponse = {
      type: "error",
      message: error instanceof Error ? error.message : "Prover worker failed",
    };
    self.postMessage(response);
  }
};

export {};
