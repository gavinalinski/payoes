use soroban_sdk::{contract, contractimpl, panic_with_error, token, Address, Bytes, BytesN, Env, Vec};

use crate::domain::error::Error;
use crate::domain::events::{PaymentIntentRegistered, ShieldedDeposit, ShieldedWithdrawal};
use crate::domain::types::PaymentIntent;
use crate::groth16::{store_verifying_key, verify_withdraw_proof, PublicInputs, PROOF_BYTES};
use crate::merkle::{append_leaf, current_root, initialize_zero_hashes, leaf_count, merkle_path, tree_depth};
use crate::storage::{
    is_paused, load_admin, load_fee_recipient, load_payment_intent, load_token,
    mark_nullifier_spent, nullifier_spent, save_fee_recipient, save_payment_intent,
};

#[contract]
pub struct ShieldedPool;

#[contractimpl]
impl ShieldedPool {
    pub fn initialize(env: Env, admin: Address, token: Address, fee_recipient: Address) {
        if env.storage().instance().has(&crate::storage::DataKey::Admin) {
            panic!("already initialized");
        }
        admin.require_auth();
        env.storage().instance().set(&crate::storage::DataKey::Admin, &admin);
        env.storage().instance().set(&crate::storage::DataKey::Token, &token);
        save_fee_recipient(&env, &fee_recipient);
        env.storage()
            .instance()
            .set(&crate::storage::DataKey::Paused, &false);
        initialize_zero_hashes(&env);
    }

    pub fn set_fee_recipient(env: Env, fee_recipient: Address) {
        let admin = load_admin(&env);
        admin.require_auth();
        save_fee_recipient(&env, &fee_recipient);
    }

    /// Swaps the contract code in place so verifier fixes do not strand pooled
    /// deposits behind a fresh contract address.
    pub fn upgrade(env: Env, new_wasm_hash: BytesN<32>) {
        let admin = load_admin(&env);
        admin.require_auth();
        env.deployer().update_current_contract_wasm(new_wasm_hash);
    }

    pub fn set_verifying_key(
        env: Env,
        alpha_g1: BytesN<64>,
        beta_g2: BytesN<128>,
        gamma_g2: BytesN<128>,
        delta_g2: BytesN<128>,
        ic: Vec<BytesN<64>>,
    ) {
        let admin = load_admin(&env);
        admin.require_auth();
        if ic.is_empty() {
            panic_with_error!(&env, Error::ProofInvalid);
        }
        store_verifying_key(&env, alpha_g1, beta_g2, gamma_g2, delta_g2, ic);
    }

    pub fn register_payment_intent(
        env: Env,
        payment_id_hash: BytesN<32>,
        recipient: Address,
        amount: i128,
        platform_fee: i128,
        asset_id: u32,
        expires_at: u64,
    ) {
        let admin = load_admin(&env);
        admin.require_auth();
        if is_paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if platform_fee < 0 || platform_fee >= amount {
            panic_with_error!(&env, Error::InvalidAmount);
        }

        let intent = PaymentIntent {
            payment_id_hash: payment_id_hash.clone(),
            recipient: recipient.clone(),
            amount,
            platform_fee,
            asset_id,
            expires_at,
            settled: false,
        };
        save_payment_intent(&env, &intent);

        PaymentIntentRegistered {
            payment_id_hash,
            recipient,
            amount,
            platform_fee,
            asset_id,
            expires_at,
        }
        .publish(&env);
    }

    pub fn deposit(env: Env, from: Address, commitment: BytesN<32>, amount: i128) {
        from.require_auth();
        if is_paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        if amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }

        let token = load_token(&env);
        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&from, &env.current_contract_address(), &amount);

        let (leaf_index, merkle_root) = append_leaf(&env, &commitment);

        ShieldedDeposit {
            commitment,
            leaf_index,
            merkle_root: merkle_root.clone(),
        }
        .publish(&env);
    }

    pub fn withdraw(
        env: Env,
        proof: Bytes,
        nullifier: BytesN<32>,
        recipient: Address,
        amount: i128,
        payment_id_hash: BytesN<32>,
        asset_id: u32,
        merkle_root: BytesN<32>,
        recipient_hash: BytesN<32>,
    ) {
        if is_paused(&env) {
            panic_with_error!(&env, Error::Paused);
        }
        if proof.len() as usize != PROOF_BYTES {
            panic_with_error!(&env, Error::ProofInvalid);
        }
        if nullifier_spent(&env, &nullifier) {
            panic_with_error!(&env, Error::NullifierSpent);
        }

        let intent = match load_payment_intent(&env, &payment_id_hash) {
            Some(value) => value,
            None => panic_with_error!(&env, Error::PaymentIntentMissing),
        };

        if intent.settled {
            panic_with_error!(&env, Error::PaymentIntentAlreadySettled);
        }
        if env.ledger().timestamp() > intent.expires_at {
            panic_with_error!(&env, Error::PaymentIntentExpired);
        }
        if intent.amount != amount || intent.asset_id != asset_id {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        if intent.recipient != recipient {
            panic_with_error!(&env, Error::RecipientMismatch);
        }
        if current_root(&env) != merkle_root {
            panic_with_error!(&env, Error::RootMismatch);
        }

        let public = PublicInputs {
            merkle_root: merkle_root.clone(),
            nullifier: nullifier.clone(),
            recipient_hash: recipient_hash.clone(),
            amount: i128_to_field_bytes(&env, amount),
            payment_id_hash: payment_id_hash.clone(),
            asset_id: u32_to_field_bytes(&env, asset_id),
        };

        verify_withdraw_proof(&env, &proof, &public)
            .unwrap_or_else(|_| panic_with_error!(&env, Error::ProofInvalid));

        mark_nullifier_spent(&env, &nullifier);

        let mut settled = intent.clone();
        settled.settled = true;
        save_payment_intent(&env, &settled);

        let merchant_amount = amount - intent.platform_fee;
        if merchant_amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }

        let token = load_token(&env);
        let token_client = token::Client::new(&env, &token);
        token_client.transfer(
            &env.current_contract_address(),
            &recipient,
            &merchant_amount,
        );
        if intent.platform_fee > 0 {
            let fee_recipient = load_fee_recipient(&env);
            token_client.transfer(
                &env.current_contract_address(),
                &fee_recipient,
                &intent.platform_fee,
            );
        }

        ShieldedWithdrawal {
            payment_id_hash: payment_id_hash.clone(),
            nullifier,
            recipient: recipient.clone(),
            amount: merchant_amount,
            platform_fee: intent.platform_fee,
            asset_id,
        }
        .publish(&env);
    }

    pub fn get_merkle_root(env: Env) -> BytesN<32> {
        current_root(&env)
    }

    pub fn get_leaf_count(env: Env) -> u32 {
        leaf_count(&env)
    }

    pub fn get_merkle_path(env: Env, leaf_index: u32) -> (Vec<BytesN<32>>, Vec<u32>) {
        merkle_path(&env, leaf_index)
    }

    pub fn get_tree_depth(env: Env) -> u32 {
        let _ = &env;
        tree_depth()
    }

    pub fn is_nullifier_spent(env: Env, nullifier: BytesN<32>) -> bool {
        nullifier_spent(&env, &nullifier)
    }
}

fn i128_to_field_bytes(env: &Env, value: i128) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    let v = value as u128;
    bytes[16..].copy_from_slice(&v.to_be_bytes());
    BytesN::from_array(env, &bytes)
}

fn u32_to_field_bytes(env: &Env, value: u32) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    bytes[28..].copy_from_slice(&value.to_be_bytes());
    BytesN::from_array(env, &bytes)
}
