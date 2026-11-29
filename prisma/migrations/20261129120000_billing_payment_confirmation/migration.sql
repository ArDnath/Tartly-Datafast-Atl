-- Dodo sends `subscription.active` when the payment method is authorised; the
-- first charge is confirmed later by `payment.succeeded`. Store that moment so
-- entitlement checks never unlock on authorisation alone.
ALTER TABLE "platform_subscription"
    ADD COLUMN "payment_confirmed_at" TIMESTAMPTZ(6);

-- Dodo includes `past_due_ends_at` while a subscription is inside its grace
-- window. A past-due snapshot without a deadline must not grant open-ended
-- access.
ALTER TABLE "platform_subscription"
    ADD COLUMN "past_due_ends_at" TIMESTAMPTZ(6);

-- A payment event can arrive before its subscription event. Keep the provider
-- subscription ID on the invoice so the later snapshot can recover that proof
-- without replaying the payment webhook.
ALTER TABLE "billing_invoice"
    ADD COLUMN "provider_subscription_id" VARCHAR(255);

UPDATE "billing_invoice" AS invoice
SET "provider_subscription_id" = event.payload #>> '{data,subscription_id}'
FROM "billing_event" AS event
WHERE event.provider_name = invoice.provider_name
  AND event.workspace_id = invoice.workspace_id
  AND event.event_type = 'payment.succeeded'
  AND event.payload #>> '{data,invoice_id}' = invoice.provider_invoice_id
  AND event.payload #>> '{data,subscription_id}' IS NOT NULL;

-- Existing paid invoices are real provider payment proof. Backfill only from
-- those rows; never invent confirmation from a checkout redirect or a status
-- string.
UPDATE "platform_subscription" AS subscription
SET "payment_confirmed_at" = (
    SELECT MAX(invoice.paid_at)
    FROM "billing_invoice" AS invoice
    WHERE invoice.workspace_id = subscription.workspace_id
      AND invoice.provider_name = subscription.provider_name
      AND invoice.status = 'paid'
      AND invoice.paid_at IS NOT NULL
      AND (
          invoice.provider_subscription_id IS NULL
          OR invoice.provider_subscription_id = subscription.provider_subscription_id
      )
)
WHERE subscription.payment_confirmed_at IS NULL
  AND EXISTS (
      SELECT 1
      FROM "billing_invoice" AS invoice
      WHERE invoice.workspace_id = subscription.workspace_id
        AND invoice.provider_name = subscription.provider_name
        AND invoice.status = 'paid'
        AND invoice.paid_at IS NOT NULL
        AND (
            invoice.provider_subscription_id IS NULL
            OR invoice.provider_subscription_id = subscription.provider_subscription_id
        )
  );

CREATE INDEX "billing_invoice_provider_name_provider_subscription_id_paid_at_idx"
    ON "billing_invoice"("provider_name", "provider_subscription_id", "paid_at");
