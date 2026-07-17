use soroban_sdk::{contracttype, Address, BytesN, Env};

pub const MAX_TREE_LEAVES: u32 = 1_048_576;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Token,
    FeeRecipient,
    Paused,
    NextLeafIndex,
    MerkleRoot,
    Leaf(u32),
    Nullifier(BytesN<32>),
    PaymentIntent(BytesN<32>),
    FilledSubtree(u32),
    VkAlpha,
    VkBeta,
    VkGamma,
    VkDelta,
    VkIc,
    ZeroHash(u32),
}

pub fn load_admin(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&DataKey::Admin)
        .expect("admin")
}

pub fn load_token(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&DataKey::Token)
        .expect("token")
}

pub fn load_fee_recipient(env: &Env) -> Address {
    env.storage()
        .instance()
        .get(&DataKey::FeeRecipient)
        .expect("fee recipient")
}

pub fn save_fee_recipient(env: &Env, fee_recipient: &Address) {
    env.storage()
        .instance()
        .set(&DataKey::FeeRecipient, fee_recipient);
}

pub fn is_paused(env: &Env) -> bool {
    env.storage()
        .instance()
        .get(&DataKey::Paused)
        .unwrap_or(false)
}

pub fn save_merkle_root(env: &Env, root: &BytesN<32>) {
    env.storage().instance().set(&DataKey::MerkleRoot, root);
}

pub fn load_merkle_root(env: &Env) -> BytesN<32> {
    env.storage()
        .instance()
        .get(&DataKey::MerkleRoot)
        .unwrap_or_else(|| BytesN::from_array(env, &[0u8; 32]))
}

pub fn next_leaf_index(env: &Env) -> u32 {
    env.storage()
        .instance()
        .get(&DataKey::NextLeafIndex)
        .unwrap_or(0)
}

pub fn set_next_leaf_index(env: &Env, index: u32) {
    env.storage()
        .instance()
        .set(&DataKey::NextLeafIndex, &index);
}

pub fn save_leaf(env: &Env, index: u32, leaf: &BytesN<32>) {
    env.storage().instance().set(&DataKey::Leaf(index), leaf);
}

pub fn nullifier_spent(env: &Env, nullifier: &BytesN<32>) -> bool {
    env.storage()
        .instance()
        .has(&DataKey::Nullifier(nullifier.clone()))
}

pub fn mark_nullifier_spent(env: &Env, nullifier: &BytesN<32>) {
    env.storage()
        .instance()
        .set(&DataKey::Nullifier(nullifier.clone()), &true);
}

pub fn save_payment_intent(env: &Env, intent: &crate::domain::types::PaymentIntent) {
    env.storage().instance().set(
        &DataKey::PaymentIntent(intent.payment_id_hash.clone()),
        intent,
    );
}

pub fn load_payment_intent(
    env: &Env,
    payment_id_hash: &BytesN<32>,
) -> Option<crate::domain::types::PaymentIntent> {
    env.storage()
        .instance()
        .get(&DataKey::PaymentIntent(payment_id_hash.clone()))
}

pub fn save_filled_subtree(env: &Env, level: u32, value: &BytesN<32>) {
    env.storage()
        .instance()
        .set(&DataKey::FilledSubtree(level), value);
}

pub fn load_filled_subtree(env: &Env, level: u32) -> BytesN<32> {
    env.storage()
        .instance()
        .get(&DataKey::FilledSubtree(level))
        .unwrap_or_else(|| BytesN::from_array(env, &[0u8; 32]))
}

pub fn has_verifying_key(env: &Env) -> bool {
    env.storage().instance().has(&DataKey::VkAlpha)
}

pub fn save_verifying_key(
    env: &Env,
    alpha_g1: &BytesN<64>,
    beta_g2: &BytesN<128>,
    gamma_g2: &BytesN<128>,
    delta_g2: &BytesN<128>,
    ic: &soroban_sdk::Vec<BytesN<64>>,
) {
    env.storage().instance().set(&DataKey::VkAlpha, alpha_g1);
    env.storage().instance().set(&DataKey::VkBeta, beta_g2);
    env.storage().instance().set(&DataKey::VkGamma, gamma_g2);
    env.storage().instance().set(&DataKey::VkDelta, delta_g2);
    env.storage().instance().set(&DataKey::VkIc, ic);
}

pub fn load_vk_alpha(env: &Env) -> Option<BytesN<64>> {
    env.storage().instance().get(&DataKey::VkAlpha)
}

pub fn load_vk_beta(env: &Env) -> Option<BytesN<128>> {
    env.storage().instance().get(&DataKey::VkBeta)
}

pub fn load_vk_gamma(env: &Env) -> Option<BytesN<128>> {
    env.storage().instance().get(&DataKey::VkGamma)
}

pub fn load_vk_delta(env: &Env) -> Option<BytesN<128>> {
    env.storage().instance().get(&DataKey::VkDelta)
}

pub fn load_vk_ic(env: &Env) -> soroban_sdk::Vec<BytesN<64>> {
    env.storage()
        .instance()
        .get(&DataKey::VkIc)
        .unwrap_or_else(|| soroban_sdk::Vec::new(env))
}

pub fn save_zero_hash(env: &Env, level: u32, value: &BytesN<32>) {
    env.storage()
        .instance()
        .set(&DataKey::ZeroHash(level), value);
}

pub fn load_zero_hash(env: &Env, level: u32) -> Option<BytesN<32>> {
    env.storage().instance().get(&DataKey::ZeroHash(level))
}
