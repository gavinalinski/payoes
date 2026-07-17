use soroban_sdk::{contractevent, Address, BytesN};

#[contractevent(topics = ["payoes", "shielded_deposit"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShieldedDeposit {
    pub commitment: BytesN<32>,
    pub leaf_index: u32,
    pub merkle_root: BytesN<32>,
}

#[contractevent(topics = ["payoes", "shielded_withdrawal"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShieldedWithdrawal {
    #[topic]
    pub payment_id_hash: BytesN<32>,
    #[topic]
    pub nullifier: BytesN<32>,
    pub recipient: Address,
    pub amount: i128,
    pub platform_fee: i128,
    pub asset_id: u32,
}

#[contractevent(topics = ["payoes", "payment_intent_registered"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentIntentRegistered {
    #[topic]
    pub payment_id_hash: BytesN<32>,
    pub recipient: Address,
    pub amount: i128,
    pub platform_fee: i128,
    pub asset_id: u32,
    pub expires_at: u64,
}
