/*
 * QA helper: create (or reset) a Dodo analytics connection for a website with
 * a known webhook secret, encrypted exactly the way the app stores it.
 *
 * Usage: npx tsx /tmp/opencode/qa-create-connection.ts <websiteId> <plaintextSecretFile>
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { encryptProviderSecret } from '../src/features/payments/server/provider-secrets';
import prisma from '../src/lib/prisma';

const [, , websiteId, secretOut] = process.argv;

if (!websiteId || !secretOut) {
  console.error('usage: qa-create-connection.ts <websiteId> <secretOutFile>');
  process.exit(1);
}

if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(websiteId)) {
  console.error(`invalid websiteId: ${websiteId}`);
  process.exit(1);
}

const plaintext = `whsec_${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '')}`;
const encrypted = encryptProviderSecret(plaintext);

await prisma.client.paymentProviderConnection.deleteMany({
  where: { websiteId, providerName: 'dodo' },
});

const row = await prisma.client.paymentProviderConnection.create({
  data: {
    id: randomUUID(),
    websiteId,
    providerName: 'dodo',
    connectionStatus: 'active',
    webhookSecretRef: encrypted,
    webhookStatus: 'configured',
  },
});

writeFileSync(secretOut, plaintext);
console.log(`connection ${row.id} created for ${websiteId}`);
await prisma.client.$disconnect();
