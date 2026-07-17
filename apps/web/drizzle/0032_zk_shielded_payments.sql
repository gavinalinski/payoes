-- ZK shielded payment flow
ALTER TYPE "payment_flow" ADD VALUE IF NOT EXISTS 'zk_shielded';

ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "zk_nullifier" text;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "zk_withdraw_tx_hash" text;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "shielded_pool_contract_id" text;
