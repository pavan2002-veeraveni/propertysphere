ALTER TABLE "deposit_transactions" ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "deposit_transactions_idempotency_key_key" ON "deposit_transactions"("idempotency_key");

ALTER TABLE "refunds" ADD COLUMN IF NOT EXISTS "idempotency_key" VARCHAR(120);
CREATE UNIQUE INDEX IF NOT EXISTS "refunds_idempotency_key_key" ON "refunds"("idempotency_key");
