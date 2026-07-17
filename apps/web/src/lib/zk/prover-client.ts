import type { ProverWorkerRequest, ProverWorkerResponse } from "./prover-worker";
import type { SpendingNote } from "./shielded-config";

export async function generateWithdrawProofInWorker(note: SpendingNote) {
  if (typeof Worker === "undefined") {
    const { generateWithdrawProof } = await import("./prover");
    return generateWithdrawProof(note);
  }

  return new Promise<Awaited<ReturnType<typeof import("./prover").generateWithdrawProof>>>(
    (resolve, reject) => {
      const worker = new Worker(new URL("./prover-worker.ts", import.meta.url), {
        type: "module",
      });

      const timeout = window.setTimeout(() => {
        worker.terminate();
        reject(new Error("Prover worker timed out"));
      }, 120_000);

      worker.onmessage = (event: MessageEvent<ProverWorkerResponse>) => {
        window.clearTimeout(timeout);
        worker.terminate();
        if (event.data.type === "withdraw_proof") {
          resolve(event.data.proof);
          return;
        }
        if (event.data.type === "error") {
          reject(new Error(event.data.message));
          return;
        }
        reject(new Error("Unexpected prover worker response"));
      };

      worker.onerror = () => {
        window.clearTimeout(timeout);
        worker.terminate();
        reject(new Error("Prover worker crashed"));
      };

      const request: ProverWorkerRequest = {
        type: "generate_withdraw_proof",
        note,
      };
      worker.postMessage(request);
    }
  );
}
