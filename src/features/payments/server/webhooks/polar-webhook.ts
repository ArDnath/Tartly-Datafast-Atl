import crypto from 'node:crypto';

const DEFAULT_TOLERANCE_SECONDS = 300;

function secureCompare(left: string, right: string) {
  const leftBuffer = Buffer.from(left, 'utf8');
  const rightBuffer = Buffer.from(right, 'utf8');

  return (
    leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer)
  );
}

/**
 * Polar endpoints created on or after 2026-09-08 use Standard Webhooks: strip
 * `whsec_` and base64-decode the remainder. Older endpoints sign with the UTF-8
 * bytes of the full secret. Accept both so existing connections keep working
 * while newly provisioned endpoints stop rejecting every valid delivery.
 */
function getSecretKeys(secret: string): Buffer[] {
  const keys = [Buffer.from(secret, 'utf8')];
  const encoded = secret.trim().replace(/^whsec_/, '');

  if (encoded) {
    try {
      const decoded = Buffer.from(encoded, 'base64');

      if (
        decoded.length >= 16 &&
        decoded.toString('base64').replace(/=+$/, '') === encoded.replace(/=+$/, '')
      ) {
        keys.push(decoded);
      }
    } catch {
      // Keep the legacy key only when the suffix is not valid base64.
    }
  }

  return keys;
}

function getSignatures(signatureHeader: string) {
  return signatureHeader
    .split(' ')
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const [version, signature] = part.split(',');

      return signature ? { version, signature } : { version: 'v1', signature: part };
    })
    .filter(part => part.version === 'v1' && part.signature);
}

export function verifyPolarSignature(
  payload: string,
  headers: Headers,
  webhookSecret: string,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
) {
  const webhookId = headers.get('webhook-id');
  const webhookTimestamp = headers.get('webhook-timestamp');
  const webhookSignature = headers.get('webhook-signature');

  if (!webhookId || !webhookTimestamp || !webhookSignature || !webhookSecret) {
    return false;
  }

  const timestamp = Number(webhookTimestamp);

  if (!timestamp) {
    return false;
  }

  const age = Math.abs(Math.floor(Date.now() / 1000) - timestamp);

  if (age > toleranceSeconds) {
    return false;
  }

  const signedPayload = `${webhookId}.${webhookTimestamp}.${payload}`;
  const signatures = getSignatures(webhookSignature);

  return getSecretKeys(webhookSecret).some(key => {
    const expected = crypto.createHmac('sha256', key).update(signedPayload).digest('base64');

    return signatures.some(({ signature }) => secureCompare(signature, expected));
  });
}
