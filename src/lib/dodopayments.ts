import crypto from 'node:crypto';

export type DodoEnvironment = 'test_mode' | 'live_mode';

export function getDodoConfig() {
  const apiKey = (process.env.DODO_PAYMENTS_API_KEY || '').trim();
  const productId = (process.env.DODO_PAYMENTS_PRODUCT_ID || '').trim();
  const webhookKey = (process.env.DODO_PAYMENTS_WEBHOOK_KEY || '').trim();
  const environment: DodoEnvironment =
    process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode';

  return {
    apiKey,
    productId,
    webhookKey,
    environment,
    baseUrl:
      environment === 'live_mode'
        ? 'https://live.dodopayments.com'
        : 'https://test.dodopayments.com',
  };
}

export function isDodoPaymentsConfigured(): boolean {
  const { apiKey, productId } = getDodoConfig();
  return Boolean(apiKey && productId);
}

export interface CreateDodoCheckoutParams {
  userId: string;
  userEmail: string;
  userName: string;
  quantity: number;
  txId: string;
  returnUrl: string;
}

export interface CreateDodoCheckoutResult {
  sessionId: string;
  checkoutUrl: string;
}

/**
 * Creates a Dodo Payments hosted checkout session for Idea Passes.
 */
export async function createDodoCheckoutSession(
  params: CreateDodoCheckoutParams
): Promise<CreateDodoCheckoutResult> {
  const { apiKey, productId, baseUrl } = getDodoConfig();
  if (!apiKey || !productId) {
    throw new Error('Dodo Payments is not configured (missing DODO_PAYMENTS_API_KEY or DODO_PAYMENTS_PRODUCT_ID).');
  }

  const response = await fetch(`${baseUrl}/checkouts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      product_cart: [
        {
          product_id: productId,
          quantity: params.quantity,
        },
      ],
      customer: {
        email: params.userEmail,
        name: params.userName || 'Scenara User',
      },
      return_url: params.returnUrl,
      metadata: {
        txId: params.txId,
        userId: params.userId,
        quantity: String(params.quantity),
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Dodo Payments checkout error (${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as { session_id?: string; checkout_url?: string };
  if (!data.checkout_url || !data.session_id) {
    throw new Error('Dodo Payments returned an incomplete checkout session response.');
  }

  return {
    sessionId: data.session_id,
    checkoutUrl: data.checkout_url,
  };
}

/**
 * Verifies a Dodo Payments webhook request following the Standard Webhooks specification.
 * Headers: webhook-id, webhook-timestamp, webhook-signature (v1,<base64>).
 */
export function verifyDodoWebhookSignature(params: {
  rawBody: string;
  webhookId: string | null;
  webhookTimestamp: string | null;
  webhookSignature: string | null;
  secret: string;
  toleranceSeconds?: number;
}): boolean {
  const {
    rawBody,
    webhookId,
    webhookTimestamp,
    webhookSignature,
    secret,
    toleranceSeconds = 300,
  } = params;

  if (!rawBody || !webhookId || !webhookTimestamp || !webhookSignature || !secret) {
    return false;
  }

  const tsNum = Number(webhookTimestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - tsNum) > toleranceSeconds) {
    return false;
  }

  const rawKey = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const keyBytes = secret.startsWith('whsec_')
    ? Buffer.from(rawKey, 'base64')
    : Buffer.from(rawKey, 'utf8');

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
  const expectedSig = crypto
    .createHmac('sha256', keyBytes)
    .update(signedContent)
    .digest('base64');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');

  const signatures = webhookSignature.split(/\s+/).filter(Boolean);
  for (const sigPart of signatures) {
    const [version, sigValue] = sigPart.split(',');
    if (version !== 'v1' || !sigValue) continue;
    const actualBuf = Buffer.from(sigValue, 'utf8');
    if (
      actualBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return true;
    }
  }

  return false;
}
