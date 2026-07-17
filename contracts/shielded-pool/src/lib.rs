#![no_std]

mod contract;
mod domain;
mod groth16;
mod merkle;
#[cfg(test)]
mod proof_fixture;
mod storage;

pub use contract::{ShieldedPool, ShieldedPoolClient};
pub use domain::error::Error;
pub use domain::events::{PaymentIntentRegistered, ShieldedDeposit, ShieldedWithdrawal};
pub use domain::types::PaymentIntent;

mod test;
