use soroban_sdk::{contracttype, Address, BytesN};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentIntent {
    pub payment_id_hash: BytesN<32>,
    pub recipient: Address,
    pub amount: i128,
    pub platform_fee: i128,
    pub asset_id: u32,
    pub expires_at: u64,
    pub settled: bool,
}
