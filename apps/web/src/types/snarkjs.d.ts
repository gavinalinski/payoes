declare module "snarkjs" {
  export type Groth16Proof = {
    pi_a: string[];
    pi_b: string[][];
    pi_c: string[];
  };

  export const groth16: {
    fullProve(
      input: Record<string, string | string[]>,
      wasm: Uint8Array,
      zkey: Uint8Array
    ): Promise<{
      proof: Groth16Proof;
      publicSignals: string[];
    }>;

    verify(
      verificationKey: unknown,
      publicSignals: string[],
      proof: Groth16Proof
    ): Promise<boolean>;
  };
}
