use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInitialized = 1,
    AlreadyInitialized = 2,
    Paused = 3,
    Unauthorized = 4,
    InvalidAmount = 5,
    InvalidCommitment = 6,
    TreeFull = 7,
    NullifierSpent = 8,
    ProofInvalid = 9,
    PaymentIntentMissing = 10,
    PaymentIntentExpired = 11,
    PaymentIntentAlreadySettled = 12,
    RootMismatch = 13,
    RecipientMismatch = 14,
}
