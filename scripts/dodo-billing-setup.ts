#!/usr/bin/env node
/* eslint-disable no-console */
import 'dotenv/config';
import DodoPayments from 'dodopayments';
import {
  buildDodoBillingProductPlan,
  getProductEnv,
  summarizeBillingProductPlan,
} from '../src/features/billing/lib/dodo-product-plan';

/**
 * Create the Dodo Products for the lifetime catalogue.
 *
 * Usage:
 *   pnpm billing:setup-dodo            # dry run, prints the catalogue
 *   pnpm billing:setup-dodo --apply    # creates missing products and prints env
 *
 * Live mode additionally requires --yes-live. Existing products are matched by
 * their `tartly*` metadata so a re-run reuses them instead of creating
 * duplicates. Add-on products are proposed prices: do not run --apply in live
 * mode until docs/PRICING_ECONOMICS.md records measured infrastructure cost.
 */

const apply = process.argv.includes('--apply');
const yesLive = process.argv.includes('--yes-live');
const apiKey = process.env.DODO_PAYMENTS_API_KEY?.trim();
const environment =
  process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode';

if (!apiKey) {
  console.error('DODO_PAYMENTS_API_KEY is required.');
  process.exit(1);
}

if (environment === 'live_mode' && apply && !yesLive) {
  console.error('Live mode requires --yes-live in addition to --apply.');
  process.exit(1);
}

const planned = buildDodoBillingProductPlan();
const client = new DodoPayments({ bearerToken: apiKey, environment });

function metadataKey(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object') {
    return null;
  }

  const values = metadata as Record<string, unknown>;
  const kind = values.tartlyPurchaseKind;

  if (kind === 'plan' && typeof values.tartlyPlanId === 'string') {
    return `plan:${values.tartlyPlanId}`;
  }

  if (
    kind === 'upgrade' &&
    typeof values.tartlyFromPlanId === 'string' &&
    typeof values.tartlyToPlanId === 'string'
  ) {
    return `upgrade:${values.tartlyFromPlanId}-to-${values.tartlyToPlanId}`;
  }

  if (kind === 'addon' && typeof values.tartlyAddOnId === 'string') {
    return `addon:${values.tartlyAddOnId}`;
  }

  return null;
}

async function listExistingProducts() {
  const existing = new Map<string, string>();

  for await (const product of client.products.list()) {
    const key = metadataKey(product.metadata);

    if (key && !existing.has(key)) {
      existing.set(key, product.product_id);
    }
  }

  return existing;
}

function priceFor(item: (typeof planned)[number]) {
  if (item.priceKind === 'one_time') {
    return {
      type: 'one_time_price',
      currency: 'USD',
      price: item.amountCents,
    } as const;
  }

  return {
    type: 'recurring_price',
    currency: 'USD',
    price: item.amountCents,
    payment_frequency_count: 1,
    payment_frequency_interval: 'Month',
    subscription_period_count: 20,
    subscription_period_interval: 'Year',
  } as const;
}

async function main() {
  console.log(`Dodo environment: ${environment}`);
  console.log(`${planned.length} lifetime products:`);
  console.log(summarizeBillingProductPlan(planned));

  if (!apply) {
    console.log('\nDry run only. Re-run with --apply to create missing products.');
    return;
  }

  const existing = await listExistingProducts();
  const productIds = new Map(existing);

  for (const item of planned) {
    if (productIds.has(item.key)) {
      console.log(`reuse ${item.key} -> ${productIds.get(item.key)}`);
      continue;
    }

    const product = await client.products.create({
      name: item.name,
      description: item.description,
      tax_category: 'digital_products',
      price: priceFor(item),
      metadata: item.metadata,
    });

    productIds.set(item.key, product.product_id);
    console.log(`create ${item.key} -> ${product.product_id}`);
  }

  console.log('\nAdd these values to the runtime environment (never commit them):\n');

  for (const [name, value] of Object.entries(getProductEnv(productIds))) {
    console.log(`${name}=${value}`);
  }
}

main().catch(error => {
  console.error('Dodo product setup failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
