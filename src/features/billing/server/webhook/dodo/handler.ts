import {
  getWebhookHeaders,
  verifyStandardWebhook,
  WebhookVerificationError,
} from '@/features/billing/lib/standard-webhook';
import { getBillingConfig } from '@/features/billing/server/provider';
import { processDodoWebhook } from '@/features/billing/server/service';
import { getBodyLimitError, readRequestBody } from '@/lib/request';
import { badRequest, json, serverError, serviceUnavailable } from '@/lib/response';

/**
 * Platform billing webhook (context A). This path is deliberately different
 * from `/api/payments/dodo/[websiteId]/webhook`, which receives the customer's
 * own revenue events. The signing secrets are different and must never be
 * accepted across contexts.
 */
export async function POST(request: Request) {
  const oversized = getBodyLimitError(request, 256 * 1024);

  if (oversized) {
    return oversized;
  }

  const config = getBillingConfig();

  if (!config) {
    return serviceUnavailable({
      code: 'billing-not-configured',
      message: 'Platform billing is not configured yet.',
    });
  }

  const payload = await readRequestBody(request, 256 * 1024);

  if (payload === null) {
    return badRequest({ code: 'payload-too-large', message: 'Webhook body is too large.' });
  }

  let verified: ReturnType<typeof verifyStandardWebhook>;

  try {
    verified = verifyStandardWebhook({
      payload,
      headers: getWebhookHeaders(request.headers),
      secret: config.webhookSecret,
    });
  } catch (error) {
    const code = error instanceof WebhookVerificationError ? error.code : 'invalid-signature';

    return badRequest({ code: `webhook-${code}`, message: 'Webhook verification failed.' });
  }

  let event: unknown;

  try {
    event = JSON.parse(verified.payload);
  } catch {
    return badRequest({
      code: 'webhook-invalid-payload',
      message: 'Webhook payload is not valid JSON.',
    });
  }

  if (
    !event ||
    typeof event !== 'object' ||
    typeof (event as { type?: unknown }).type !== 'string'
  ) {
    return badRequest({ code: 'webhook-unsupported', message: 'Webhook event type is missing.' });
  }

  try {
    const result = await processDodoWebhook(
      {
        id: verified.id,
        type: (event as { type: string }).type,
        // Signature tolerance uses the delivery timestamp, but lifecycle
        // ordering must use when the provider says the event occurred. Dodo's
        // body timestamp can be older than a delayed delivery header.
        timestamp: getEventTimestamp(event, verified.timestamp),
        payload: event,
      },
      config,
    );

    return json({ received: true, status: result });
  } catch {
    // The provider retries on 5xx. The raw error is stored on the billing
    // event row; it never reaches the response or the logs.
    return serverError({
      code: 'billing-webhook-processing-failed',
      message: 'The billing event could not be processed.',
    });
  }
}

/**
 * Dodo documents `timestamp` in the event body as the occurrence time and
 * `webhook-timestamp` as the delivery time. Accept ISO strings and Unix
 * seconds/milliseconds so a provider format change cannot silently fall back
 * to delivery ordering.
 */
function getEventTimestamp(event: unknown, fallback: Date): Date {
  const raw = (event as { timestamp?: unknown } | null)?.timestamp;

  if (typeof raw === 'string' && raw.trim()) {
    const numeric = Number(raw);

    if (Number.isFinite(numeric)) {
      const parsed = new Date(numeric > 1e11 ? numeric : numeric * 1000);

      if (Number.isFinite(parsed.getTime())) {
        return parsed;
      }
    }

    const parsed = new Date(raw);

    if (Number.isFinite(parsed.getTime())) {
      return parsed;
    }
  }

  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = new Date(raw > 1e11 ? raw : raw * 1000);

    if (Number.isFinite(parsed.getTime())) {
      return parsed;
    }
  }

  return fallback;
}
