import { z } from 'zod';
import { getBillingConfig } from '@/features/billing/server/provider';
import { mapProviderError } from '@/features/billing/server/provider-error';
import { getDodoBillingProvider } from '@/features/billing/server/providers/dodo';
import { isAddOnId } from '@/lib/plans';
import prisma from '@/lib/prisma';
import { consumeRateLimit, rateLimitKey } from '@/lib/rate-limit';
import { parseRequest } from '@/lib/request';
import { badRequest, forbidden, json, serviceUnavailable, tooManyRequests } from '@/lib/response';
import { requireWorkspaceAccess } from '@/lib/workspace-auth';
import { recordAuditEvent } from '@/queries/prisma';

const schema = z.strictObject({
  workspaceId: z.uuid(),
  addOnId: z.string().min(1),
});

/**
 * Cancel one monthly capacity add-on at the provider's next billing date.
 * Lifetime plans are paid once and cannot be cancelled. Local capacity stays
 * active until Dodo's signed cancellation webhook arrives.
 */
export async function POST(request: Request) {
  const { auth, body, error } = await parseRequest(request, schema);

  if (error) {
    return error();
  }

  const access = await requireWorkspaceAccess(auth.user, body.workspaceId, 'OWNER');

  if (!access) {
    return forbidden({
      code: 'billing-owner-required',
      message: 'Only the workspace owner can manage billing.',
    });
  }

  if (!isAddOnId(body.addOnId)) {
    return badRequest({
      code: 'addon-invalid',
      message: 'That add-on is not available.',
    });
  }

  const rateLimit = await consumeRateLimit({
    key: rateLimitKey('billing-addon-cancel:workspace', body.workspaceId),
    limit: 20,
    windowSeconds: 600,
  });

  if (!rateLimit.allowed) {
    return tooManyRequests(
      {
        code: 'billing-addon-cancel-rate-limited',
        message: 'Too many cancellation attempts. Wait a moment and try again.',
      },
      rateLimit.retryAfterSeconds,
    );
  }

  const config = getBillingConfig();

  if (!config) {
    return serviceUnavailable({
      code: 'billing-not-configured',
      message: 'Platform billing is not configured yet.',
    });
  }

  const addOn = await prisma.client.workspaceAddOn.findUnique({
    where: {
      workspaceId_addOnId: { workspaceId: body.workspaceId, addOnId: body.addOnId },
    },
    select: { status: true, providerSubscriptionId: true },
  });

  if (!addOn || addOn.status !== 'active' || !addOn.providerSubscriptionId) {
    return badRequest({
      code: 'addon-not-active',
      message: 'This add-on is not active on the workspace.',
    });
  }

  try {
    const provider = getDodoBillingProvider(config);
    await provider.cancelAtPeriodEnd(addOn.providerSubscriptionId);

    await recordAuditEvent({
      auth,
      request,
      eventType: 'billing.addon.cancel_scheduled',
      resourceType: 'workspace',
      resourceId: body.workspaceId,
      metadata: { addOnId: body.addOnId, provider: 'dodo' },
    });

    return json({ ok: true, pending: true, addOnId: body.addOnId });
  } catch (cause) {
    return mapProviderError({
      cause,
      event: 'billing.addon_cancel.failed',
      fields: { workspaceId: body.workspaceId, addOnId: body.addOnId },
    });
  }
}
