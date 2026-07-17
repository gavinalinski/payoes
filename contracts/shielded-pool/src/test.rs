#![cfg(test)]

use super::*;
use soroban_sdk::{testutils::Address as _, token, Address, Bytes, BytesN, Env};

fn setup(env: &Env) -> (Address, Address, Address, Address, Address) {
    env.cost_estimate().budget().reset_unlimited();
    let admin = Address::generate(env);
    let depositor = Address::generate(env);
    let merchant = Address::generate(env);
    let fee_recipient = Address::generate(env);
    let token_admin = Address::generate(env);

    let token_contract = env.register_stellar_asset_contract_v2(token_admin.clone());
    let token = token_contract.address();
    let token_client = token::StellarAssetClient::new(env, &token);
    token_client.mint(&depositor, &100_000_000);

    let contract_id = env.register(ShieldedPool, ());
    let client = ShieldedPoolClient::new(env, &contract_id);
    client.initialize(&admin, &token, &fee_recipient);

    (contract_id, depositor, merchant, fee_recipient, token)
}

#[test]
fn registers_payment_intent_and_tracks_root() {
    let env = Env::default();
    env.mock_all_auths();

    let (contract_id, _depositor, merchant, _fee_recipient, _token) = setup(&env);
    let client = ShieldedPoolClient::new(&env, &contract_id);

    let payment_hash = BytesN::from_array(&env, &[7u8; 32]);
    client.register_payment_intent(&payment_hash, &merchant, &10_000_000, &100_000, &1, &9_999_999_999);

    let root = client.get_merkle_root();
    assert_eq!(root, BytesN::from_array(&env, &[0u8; 32]));
}

#[test]
fn deposit_updates_merkle_root() {
    let env = Env::default();
    env.mock_all_auths();

    let (contract_id, depositor, _merchant, _fee_recipient, _token) = setup(&env);
    let client = ShieldedPoolClient::new(&env, &contract_id);

    let commitment = BytesN::from_array(&env, &[3u8; 32]);
    client.deposit(&depositor, &commitment, &10_000_000);

    let root = client.get_merkle_root();
    assert_ne!(root, BytesN::from_array(&env, &[0u8; 32]));
    assert_eq!(client.get_leaf_count(), 1);
}

#[test]
#[should_panic(expected = "Error(Contract, #9)")]
fn withdraw_rejects_without_verifying_key() {
    let env = Env::default();
    env.mock_all_auths();

    let (contract_id, depositor, merchant, _fee_recipient, _token) = setup(&env);
    let client = ShieldedPoolClient::new(&env, &contract_id);

    let payment_hash = BytesN::from_array(&env, &[8u8; 32]);
    client.register_payment_intent(&payment_hash, &merchant, &10_000_000, &100_000, &1, &9_999_999_999);

    let commitment = BytesN::from_array(&env, &[4u8; 32]);
    client.deposit(&depositor, &commitment, &10_000_000);
    let root = client.get_merkle_root();

    let nullifier = BytesN::from_array(&env, &[1u8; 32]);
    let proof_bytes = [1u8; 256];
    client.withdraw(
        &Bytes::from_array(&env, &proof_bytes),
        &nullifier,
        &merchant,
        &10_000_000,
        &payment_hash,
        &1,
        &root,
        &BytesN::from_array(&env, &[2u8; 32]),
    );
}

#[test]
fn merkle_path_has_tree_depth_elements() {
    let env = Env::default();
    env.mock_all_auths();

    let (contract_id, depositor, _merchant, _fee_recipient, _token) = setup(&env);
    let client = ShieldedPoolClient::new(&env, &contract_id);

    let commitment = BytesN::from_array(&env, &[5u8; 32]);
    client.deposit(&depositor, &commitment, &10_000_000);

    let (path_elements, path_indices) = client.get_merkle_path(&0);
    assert_eq!(path_elements.len(), 20);
    assert_eq!(path_indices.len(), 20);
}
