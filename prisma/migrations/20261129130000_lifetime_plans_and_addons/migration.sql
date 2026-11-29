-- Owner decision 2026-11-29: the two monthly plans are replaced by three
-- one-time lifetime plans. Existing rows are renamed to their lifetime
-- equivalents so no tenant loses its stored entitlement.
UPDATE "workspace" SET "plan_id" = 'solo' WHERE "plan_id" = 'starter';
UPDATE "workspace" SET "plan_id" = 'studio' WHERE "plan_id" = 'pro';
UPDATE "platform_subscription" SET "plan_id" = 'solo' WHERE "plan_id" = 'starter';
UPDATE "platform_subscription" SET "plan_id" = 'studio' WHERE "plan_id" = 'pro';
UPDATE "billing_subscription_change" SET "from_plan_id" = 'solo' WHERE "from_plan_id" = 'starter';
UPDATE "billing_subscription_change" SET "to_plan_id" = 'solo' WHERE "to_plan_id" = 'starter';
UPDATE "billing_subscription_change" SET "from_plan_id" = 'studio' WHERE "from_plan_id" = 'pro';
UPDATE "billing_subscription_change" SET "to_plan_id" = 'studio' WHERE "to_plan_id" = 'pro';

-- A confirmed recurring subscription becomes a lifetime entitlement. Rows
-- without proof of payment stay incomplete and must not be granted access.
UPDATE "platform_subscription"
SET "interval" = 'lifetime', "lifecycle_status" = 'LIFETIME'
WHERE "payment_confirmed_at" IS NOT NULL
  AND "lifecycle_status" IN ('ACTIVE', 'TRIALING');

-- Monthly capacity add-ons are separate recurring purchases in context A.
-- One row per add-on type makes repeated webhook deliveries idempotent.
CREATE TABLE "workspace_addon" (
    "workspace_addon_id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "add_on_id" VARCHAR(50) NOT NULL,
    "provider_name" VARCHAR(50) NOT NULL,
    "provider_subscription_id" VARCHAR(100),
    "product_id" VARCHAR(100) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "amount_cents" INTEGER NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'USD',
    "purchased_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    "cancelled_at" TIMESTAMPTZ(6),
    "last_event_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    "last_event_priority" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
    CONSTRAINT "workspace_addon_pkey" PRIMARY KEY ("workspace_addon_id"),
    CONSTRAINT "workspace_addon_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("workspace_id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "workspace_addon_add_on_id_check" CHECK ("add_on_id" IN ('events_250k', 'events_500k', 'events_1m', 'replays_250')),
    CONSTRAINT "workspace_addon_status_check" CHECK ("status" IN ('active', 'cancelled'))
);

CREATE UNIQUE INDEX "workspace_addon_workspace_id_add_on_id_key"
    ON "workspace_addon"("workspace_id", "add_on_id");
CREATE INDEX "workspace_addon_workspace_id_status_idx"
    ON "workspace_addon"("workspace_id", "status");
CREATE INDEX "workspace_addon_provider_name_provider_subscription_id_idx"
    ON "workspace_addon"("provider_name", "provider_subscription_id");
