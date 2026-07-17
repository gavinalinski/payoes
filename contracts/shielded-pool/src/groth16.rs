use ethnum::u256;
use soroban_sdk::crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine};
use soroban_sdk::{Bytes, BytesN, Env, U256, Vec};

use crate::domain::error::Error;
use crate::storage;

/// Groth16 proof payload: pi_a (64) || pi_b (128) || pi_c (64) = 256 bytes.
pub const PROOF_BYTES: usize = 256;

/// Circom emits circuit outputs ahead of declared public inputs, so the withdraw
/// circuit exposes four outputs plus six inputs. See circuits/withdraw/withdraw.circom.
pub const PUBLIC_INPUT_COUNT: usize = 10;

/// BN254 scalar field modulus r.
const FR_MODULUS: u256 = u256::from_words(
    0x30644e72_e131a029_b85045b6_8181585d,
    0x2833e848_79b97091_43e1f593_f0000001,
);

/// Public inputs the circuit binds the withdrawal to.
pub struct PublicInputs {
    pub merkle_root: BytesN<32>,
    pub nullifier: BytesN<32>,
    pub recipient_hash: BytesN<32>,
    pub amount: BytesN<32>,
    pub payment_id_hash: BytesN<32>,
    pub asset_id: BytesN<32>,
}

/// Verifies the Groth16 proof against the stored verifying key.
///
/// All curve arithmetic runs through the BN254 host functions; the host also
/// validates point encodings, so no in-WASM curve or subgroup checks are needed.
pub fn verify_withdraw_proof(env: &Env, proof: &Bytes, public: &PublicInputs) -> Result<(), Error> {
    if proof.len() as usize != PROOF_BYTES {
        return Err(Error::ProofInvalid);
    }

    if !storage::has_verifying_key(env) {
        return Err(Error::NotInitialized);
    }

    let mut raw = [0u8; PROOF_BYTES];
    proof.copy_into_slice(&mut raw);

    let pi_a = g1_from_slice(env, &raw[..64]);
    let pi_b = g2_from_slice(env, &raw[64..192]);
    let pi_c = g1_from_slice(env, &raw[192..]);

    let alpha = Bn254G1Affine::from_bytes(storage::load_vk_alpha(env).ok_or(Error::NotInitialized)?);
    let beta = Bn254G2Affine::from_bytes(storage::load_vk_beta(env).ok_or(Error::NotInitialized)?);
    let gamma = Bn254G2Affine::from_bytes(storage::load_vk_gamma(env).ok_or(Error::NotInitialized)?);
    let delta = Bn254G2Affine::from_bytes(storage::load_vk_delta(env).ok_or(Error::NotInitialized)?);

    let ic = storage::load_vk_ic(env);
    if ic.len() as usize != PUBLIC_INPUT_COUNT + 1 {
        return Err(Error::ProofInvalid);
    }

    let bn254 = env.crypto().bn254();

    let mut ic_points: Vec<Bn254G1Affine> = Vec::new(env);
    for index in 1..ic.len() {
        ic_points.push_back(Bn254G1Affine::from_bytes(ic.get_unchecked(index)));
    }

    // acc = IC[0] + sum(scalar_i * IC[i + 1])
    let msm = bn254.g1_msm(ic_points, public_input_scalars(env, public));
    let acc = bn254.g1_add(&Bn254G1Affine::from_bytes(ic.get_unchecked(0)), &msm);

    // e(A, B) = e(alpha, beta) * e(acc, gamma) * e(C, delta) rearranged as a
    // single product that must equal one: e(-A, B) * e(alpha, beta) * e(acc, gamma) * e(C, delta).
    let g1_points = soroban_sdk::vec![env, -&pi_a, alpha, acc, pi_c];
    let g2_points = soroban_sdk::vec![env, pi_b, beta, gamma, delta];

    if !bn254.pairing_check(g1_points, g2_points) {
        return Err(Error::ProofInvalid);
    }

    Ok(())
}

pub fn store_verifying_key(
    env: &Env,
    alpha_g1: BytesN<64>,
    beta_g2: BytesN<128>,
    gamma_g2: BytesN<128>,
    delta_g2: BytesN<128>,
    ic: Vec<BytesN<64>>,
) {
    storage::save_verifying_key(env, &alpha_g1, &beta_g2, &gamma_g2, &delta_g2, &ic);
}

/// Public signal order must match snarkjs, which lists circuit outputs before
/// declared public inputs.
fn public_input_scalars(env: &Env, public: &PublicInputs) -> Vec<Bn254Fr> {
    let recipient_hash = scalar_from_bytes(env, &public.recipient_hash);
    let amount = scalar_from_bytes(env, &public.amount);
    let payment_id_hash = scalar_from_bytes(env, &public.payment_id_hash);
    let asset_id = scalar_from_bytes(env, &public.asset_id);

    soroban_sdk::vec![
        env,
        recipient_hash.clone(),
        amount.clone(),
        payment_id_hash.clone(),
        asset_id.clone(),
        scalar_from_bytes(env, &public.merkle_root),
        scalar_from_bytes(env, &public.nullifier),
        recipient_hash,
        amount,
        payment_id_hash,
        asset_id,
    ]
}

/// Reduces a 32-byte value into the BN254 scalar field.
///
/// The circuit witness builder reduces its inputs modulo r, so hash-derived
/// signals such as the SHA-256 recipient and payment hashes must be reduced the
/// same way here. Since 2^256 / r < 6, at most five subtractions are required.
fn scalar_from_bytes(env: &Env, bytes: &BytesN<32>) -> Bn254Fr {
    let mut value = u256::from_be_bytes(bytes.to_array());

    while value >= FR_MODULUS {
        value -= FR_MODULUS;
    }

    Bn254Fr::from_u256(U256::from_be_bytes(
        env,
        &Bytes::from_array(env, &value.to_be_bytes()),
    ))
}

fn g1_from_slice(env: &Env, bytes: &[u8]) -> Bn254G1Affine {
    let mut raw = [0u8; 64];
    raw.copy_from_slice(bytes);
    Bn254G1Affine::from_bytes(BytesN::from_array(env, &raw))
}

fn g2_from_slice(env: &Env, bytes: &[u8]) -> Bn254G2Affine {
    let mut raw = [0u8; 128];
    raw.copy_from_slice(bytes);
    Bn254G2Affine::from_bytes(BytesN::from_array(env, &raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reduce(env: &Env, raw: &[u8; 32]) -> [u8; 32] {
        scalar_from_bytes(env, &BytesN::from_array(env, raw))
            .to_bytes()
            .to_array()
    }

    #[test]
    fn reduces_sha256_recipient_hash_like_the_circuit() {
        let env = Env::default();

        // SHA-256 digests routinely exceed r, and the Circom witness builder
        // reduces them, so the verifier has to reduce identically.
        let raw = [
            0xbe, 0x30, 0x83, 0xe4, 0x20, 0x8e, 0x4c, 0x69, 0x31, 0x7a, 0x4c, 0x9d, 0x43, 0x1b,
            0xf2, 0xe3, 0xc4, 0x65, 0x47, 0x80, 0x41, 0x7d, 0x0c, 0xa7, 0xa5, 0x0a, 0xf3, 0x2d,
            0x17, 0x69, 0xad, 0xbd,
        ];
        let expected = [
            0x2d, 0x03, 0x98, 0x8b, 0x7c, 0xf9, 0x6b, 0xec, 0x08, 0x89, 0x7b, 0x79, 0xbe, 0x97,
            0xe9, 0xcc, 0x4b, 0xc9, 0x8e, 0xa6, 0xd4, 0x50, 0xba, 0xf3, 0xd9, 0x65, 0x12, 0x71,
            0x47, 0x69, 0xad, 0xba,
        ];

        assert_eq!(reduce(&env, &raw), expected);
    }

    #[test]
    fn reduces_sha256_payment_id_hash_like_the_circuit() {
        let env = Env::default();

        let raw = [
            0x34, 0x3a, 0xeb, 0x16, 0x28, 0x16, 0xc8, 0x43, 0x43, 0xc5, 0x2d, 0x7a, 0x2a, 0x50,
            0x27, 0xe1, 0x44, 0x57, 0xbb, 0x5d, 0xd2, 0x4a, 0x64, 0xa6, 0x45, 0xa2, 0x7c, 0x27,
            0x27, 0x12, 0x75, 0xc6,
        ];
        let expected = [
            0x03, 0xd6, 0x9c, 0xa3, 0x46, 0xe5, 0x28, 0x19, 0x8b, 0x74, 0xe7, 0xc3, 0xa8, 0xce,
            0xcf, 0x84, 0x1c, 0x23, 0xd3, 0x15, 0x58, 0x90, 0xf4, 0x15, 0x01, 0xc0, 0x86, 0x93,
            0x37, 0x12, 0x75, 0xc5,
        ];

        assert_eq!(reduce(&env, &raw), expected);
    }

    #[test]
    fn leaves_values_below_the_modulus_untouched() {
        let env = Env::default();

        let mut raw = [0u8; 32];
        raw[31] = 42;

        assert_eq!(reduce(&env, &raw), raw);
    }

    #[test]
    fn reduces_the_modulus_itself_to_zero() {
        let env = Env::default();

        let raw = [
            0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81,
            0x58, 0x5d, 0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93,
            0xf0, 0x00, 0x00, 0x01,
        ];

        assert_eq!(reduce(&env, &raw), [0u8; 32]);
    }

    #[test]
    fn reduces_the_largest_possible_digest() {
        let env = Env::default();

        // 2^256 - 1 needs the maximum five subtractions.
        assert_eq!(
            reduce(&env, &[0xffu8; 32]),
            [
                0x0e, 0x0a, 0x77, 0xc1, 0x9a, 0x07, 0xdf, 0x2f, 0x66, 0x6e, 0xa3, 0x6f, 0x78, 0x79,
                0x46, 0x2e, 0x36, 0xfc, 0x76, 0x95, 0x9f, 0x60, 0xcd, 0x29, 0xac, 0x96, 0x34, 0x1c,
                0x4f, 0xff, 0xff, 0xfa,
            ]
        );
    }
}
