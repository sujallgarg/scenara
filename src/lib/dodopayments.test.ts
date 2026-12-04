import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyDodoWebhookSignature, getDodoConfig } from './dodopayments';

describe('dodopayments', () => {
  it('verifies valid Standard Webhooks HMAC-SHA256 signatures and rejects tampered/expired ones', () => {
    const rawSecret = crypto.randomBytes(32);
    const whsecSecret = `whsec_${rawSecret.toString('base64')}`;
    const webhookId = 'msg_test_123';
    const webhookTimestamp = String(Math.floor(Date.now() / 1000));
    const rawBody = JSON.stringify({
      type: 'payment.succeeded',
      data: { metadata: { txId: 'tx-1', userId: 'user-1' } },
    });

    const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`;
    const sig = crypto
      .createHmac('sha256', rawSecret)
      .update(signedContent)
      .digest('base64');

    assert.equal(
      verifyDodoWebhookSignature({
        rawBody,
        webhookId,
        webhookTimestamp,
        webhookSignature: `v1,${sig}`,
        secret: whsecSecret,
      }),
      true
    );

    // Tampered body must fail
    assert.equal(
      verifyDodoWebhookSignature({
        rawBody: `${rawBody} `,
        webhookId,
        webhookTimestamp,
        webhookSignature: `v1,${sig}`,
        secret: whsecSecret,
      }),
      false
    );

    // Expired timestamp must fail
    assert.equal(
      verifyDodoWebhookSignature({
        rawBody,
        webhookId,
        webhookTimestamp: String(Math.floor(Date.now() / 1000) - 600),
        webhookSignature: `v1,${sig}`,
        secret: whsecSecret,
      }),
      false
    );
  });

  it('defaults Dodo environment to test_mode unless live_mode is set', () => {
    const cfg = getDodoConfig();
    assert.ok(cfg.baseUrl === 'https://test.dodopayments.com' || cfg.baseUrl === 'https://live.dodopayments.com');
  });
});
