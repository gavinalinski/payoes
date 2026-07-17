declare module "circomlibjs" {
  export function buildPoseidon(): Promise<{
    (inputs: bigint[]): bigint;
    F: {
      toObject(value: bigint): bigint;
    };
  }>;
}
