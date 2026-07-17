use soroban_poseidon::PoseidonSponge;
use soroban_sdk::crypto::bn254::Bn254Fr;
use soroban_sdk::{Bytes, BytesN, Env, U256, Vec};

use crate::storage::{
    load_filled_subtree, load_merkle_root, load_zero_hash, save_filled_subtree, save_leaf,
    save_merkle_root, save_zero_hash,
};

const TREE_DEPTH: u32 = 20;

pub fn tree_depth() -> u32 {
    TREE_DEPTH
}

fn field_from_bytes(env: &Env, bytes: &BytesN<32>) -> U256 {
    U256::from_be_bytes(env, &Bytes::from_array(env, &bytes.to_array()))
}

fn field_to_bytes(env: &Env, value: U256) -> BytesN<32> {
    let mut arr = [0u8; 32];
    value.to_be_bytes().copy_into_slice(&mut arr);
    BytesN::from_array(env, &arr)
}

pub fn hash_pair(env: &Env, left: &BytesN<32>, right: &BytesN<32>) -> BytesN<32> {
    let mut sponge = PoseidonSponge::<3, Bn254Fr>::new(env);
    let inputs = soroban_sdk::vec![
        env,
        field_from_bytes(env, left),
        field_from_bytes(env, right)
    ];
    field_to_bytes(env, sponge.compute_hash(&inputs))
}

fn zero_leaf(env: &Env) -> BytesN<32> {
    BytesN::from_array(env, &[0u8; 32])
}

pub fn initialize_zero_hashes(env: &Env) {
    let mut current = zero_leaf(env);
    save_zero_hash(env, 0, &current);
    for level in 0..TREE_DEPTH {
        current = hash_pair(env, &current, &current);
        save_zero_hash(env, level + 1, &current);
    }
}

fn zero_hash_at_level(env: &Env, level: u32) -> BytesN<32> {
    load_zero_hash(env, level).unwrap_or_else(|| zero_leaf(env))
}

pub fn append_leaf(env: &Env, commitment: &BytesN<32>) -> (u32, BytesN<32>) {
    let index = crate::storage::next_leaf_index(env);
    if index >= crate::storage::MAX_TREE_LEAVES {
        panic!("tree full");
    }

    save_leaf(env, index, commitment);
    crate::storage::set_next_leaf_index(env, index + 1);

    let mut current = commitment.clone();
    let mut idx = index;
    for level in 0..TREE_DEPTH {
        if idx % 2 == 0 {
            save_filled_subtree(env, level, &current);
            current = hash_pair(env, &current, &zero_hash_at_level(env, level));
        } else {
            let left = load_filled_subtree(env, level);
            current = hash_pair(env, &left, &current);
        }
        idx /= 2;
    }

    save_merkle_root(env, &current);
    (index, current)
}

pub fn current_root(env: &Env) -> BytesN<32> {
    load_merkle_root(env)
}

pub fn merkle_path(env: &Env, leaf_index: u32) -> (Vec<BytesN<32>>, Vec<u32>) {
    let mut path_elements = Vec::new(env);
    let mut path_indices = Vec::new(env);
    let mut idx = leaf_index;

    for level in 0..TREE_DEPTH {
        let is_right = idx % 2;
        path_indices.push_back(is_right);
        let sibling = if is_right == 0 {
            zero_hash_at_level(env, level)
        } else {
            load_filled_subtree(env, level)
        };
        path_elements.push_back(sibling);
        idx /= 2;
    }

    (path_elements, path_indices)
}

pub fn leaf_count(env: &Env) -> u32 {
    crate::storage::next_leaf_index(env)
}
