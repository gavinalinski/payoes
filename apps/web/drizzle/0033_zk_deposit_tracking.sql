-- Additional ZK shielded payment tracking columns
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "zk_deposit_tx_hash" text;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "zk_leaf_index" integer;
