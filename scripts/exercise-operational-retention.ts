#!/usr/bin/env node
/* eslint-disable no-console */
import 'dotenv/config';
import { runOperationalDataRetentionJob } from '../src/features/system/cron/jobs/data-retention';
import prisma from '../src/lib/prisma';

const OLD_DAYS = 120;
const FRESH_DAYS = 1;

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function main() {
  const now = new Date();
  const oldReceived = daysAgo(OLD_DAYS);
  const freshReceived = daysAgo(FRESH_DAYS);
  const oldCreated = daysAgo(OLD_DAYS);
  const freshCreated = daysAgo(FRESH_DAYS);

  // Minimal tenant skeleton.
  const user = await prisma.client.user.create({
    data: {
      id: crypto.randomUUID(),
      username: `retention-exercise-${Date.now()}@invalid.local`,
      role: 'user',
      password: null,
    },
  });
  const workspace = await prisma.client.workspace.create({
    data: {
      id: crypto.randomUUID(),
      name: 'retention-exercise',
      slug: `retention-exercise-${Date.now()}`,
      ownerId: user.id,
    },
  });
  const website = await prisma.client.website.create({
    data: {
      id: crypto.randomUUID(),
      name: 'retention-exercise-site',
      domain: 'retention-exercise.invalid',
      workspaceId: workspace.id,
      userId: user.id,
    },
  });

  const websiteId = website.id;

  // Seed old + fresh rows.
  const oldProvider = await prisma.client.providerEvent.create({
    data: {
      websiteId,
      providerName: 'stripe',
      providerEventKey: `old-${Date.now()}`,
      eventType: 'charge.succeeded',
      processingStatus: 'received',
      rawPayload: { secret: 'example-old-provider-payload' },
      rawPayloadRef: 'old-ref',
      receivedAt: oldReceived,
    },
  });
  const freshProvider = await prisma.client.providerEvent.create({
    data: {
      websiteId,
      providerName: 'stripe',
      providerEventKey: `fresh-${Date.now()}`,
      eventType: 'charge.succeeded',
      processingStatus: 'received',
      rawPayload: { secret: 'example-fresh-provider-payload' },
      rawPayloadRef: 'fresh-ref',
      receivedAt: freshReceived,
    },
  });

  const oldBilling = await prisma.client.billingEvent.create({
    data: {
      providerName: 'dodo',
      providerEventId: `old-billing-${Date.now()}`,
      eventType: 'payment.succeeded',
      payload: { secret: 'example-old-billing-payload' },
      eventAt: oldReceived,
      receivedAt: oldReceived,
    },
  });
  const freshBilling = await prisma.client.billingEvent.create({
    data: {
      providerName: 'dodo',
      providerEventId: `fresh-billing-${Date.now()}`,
      eventType: 'payment.succeeded',
      payload: { secret: 'example-fresh-billing-payload' },
      eventAt: freshReceived,
      receivedAt: freshReceived,
    },
  });

  const oldAudit = await prisma.client.auditEvent.create({
    data: {
      eventType: 'test.event',
      ipAddress: '203.0.113.9',
      createdAt: oldCreated,
    },
  });
  const freshAudit = await prisma.client.auditEvent.create({
    data: {
      eventType: 'test.event',
      ipAddress: '203.0.113.10',
      createdAt: freshCreated,
    },
  });

  // Run job.
  const summary = await runOperationalDataRetentionJob({ client: prisma.client as any, now });

  // Verify old rows redacted.
  const oldProviderAfter = await prisma.client.providerEvent.findUnique({
    where: { id: oldProvider.id },
  });
  const freshProviderAfter = await prisma.client.providerEvent.findUnique({
    where: { id: freshProvider.id },
  });
  const oldBillingAfter = await prisma.client.billingEvent.findUnique({
    where: { id: oldBilling.id },
  });
  const freshBillingAfter = await prisma.client.billingEvent.findUnique({
    where: { id: freshBilling.id },
  });
  const oldAuditAfter = await prisma.client.auditEvent.findUnique({ where: { id: oldAudit.id } });
  const freshAuditAfter = await prisma.client.auditEvent.findUnique({
    where: { id: freshAudit.id },
  });

  const evidence = {
    seeded: { provider: 2, billing: 2, audit: 2 },
    summary,
    oldProviderRedacted:
      oldProviderAfter?.rawPayload === null && oldProviderAfter?.rawPayloadRef === null,
    freshProviderIntact:
      freshProviderAfter?.rawPayload !== null && freshProviderAfter?.rawPayloadRef === 'fresh-ref',
    oldBillingRedacted: JSON.stringify(oldBillingAfter?.payload) === '{}',
    freshBillingIntact: JSON.stringify(freshBillingAfter?.payload) !== '{}',
    oldAuditRedacted: oldAuditAfter?.ipAddress === null,
    freshAuditIntact: freshAuditAfter?.ipAddress === '203.0.113.10',
    oldRowsStillPresent: Boolean(oldProviderAfter && oldBillingAfter && oldAuditAfter),
    freshRowsStillPresent: Boolean(freshProviderAfter && freshBillingAfter && freshAuditAfter),
  };

  console.log(JSON.stringify(evidence, null, 2));

  // Cleanup.
  await prisma.client.providerEvent.deleteMany({
    where: { id: { in: [oldProvider.id, freshProvider.id] } },
  });
  await prisma.client.billingEvent.deleteMany({
    where: { id: { in: [oldBilling.id, freshBilling.id] } },
  });
  await prisma.client.auditEvent.deleteMany({
    where: { id: { in: [oldAudit.id, freshAudit.id] } },
  });
  await prisma.client.website.delete({ where: { id: websiteId } });
  await prisma.client.workspace.delete({ where: { id: workspace.id } });
  await prisma.client.user.delete({ where: { id: user.id } });

  const ok =
    evidence.oldProviderRedacted &&
    evidence.freshProviderIntact &&
    evidence.oldBillingRedacted &&
    evidence.freshBillingIntact &&
    evidence.oldAuditRedacted &&
    evidence.freshAuditIntact &&
    evidence.oldRowsStillPresent &&
    evidence.freshRowsStillPresent &&
    summary.providerPayloadsRedacted >= 1 &&
    summary.billingPayloadsRedacted >= 1 &&
    summary.auditIpsRedacted >= 1;

  if (!ok) {
    console.error('VERIFICATION FAILED');
    process.exit(1);
  }
  console.log('VERIFICATION OK');
}

main()
  .catch(err => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.client.$disconnect();
  });
