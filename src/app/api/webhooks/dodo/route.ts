import { NextRequest, NextResponse } from 'next/server';
import { getDodoConfig, verifyDodoWebhookSignature } from '@/lib/dodopayments';
import { failPassPayment, settlePassPayment } from '@/lib/billing';

export async function POST(req: NextRequest) {
  const { webhookKey } = getDodoConfig();
  if (!webhookKey) {
    console.error('[dodo webhook] DODO_PAYMENTS_WEBHOOK_KEY is not configured');
    return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 });
  }

  const rawBody = await req.text();
  const isValid = verifyDodoWebhookSignature({
    rawBody,
    webhookId: req.headers.get('webhook-id'),
    webhookTimestamp: req.headers.get('webhook-timestamp'),
    webhookSignature: req.headers.get('webhook-signature'),
    secret: webhookKey,
  });

  if (!isValid) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
  }

  let payload: {
    type?: string;
    data?: {
      payment_id?: string;
      status?: string;
      metadata?: { txId?: string; userId?: string; quantity?: string };
    };
  };

  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
  }

  const eventType = payload.type || '';
  const metadata = payload.data?.metadata;
  const txId = metadata?.txId;
  const userId = metadata?.userId;

  if (!txId || !userId) {
    // Acknowledge unrelated Dodo events cleanly without erroring
    return NextResponse.json({ received: true, ignored: true });
  }

  try {
    if (eventType === 'payment.succeeded') {
      const settled = await settlePassPayment({ userId, txId });
      return NextResponse.json({
        received: true,
        settled: settled.settled,
        alreadySettled: settled.alreadySettled ?? false,
      });
    }

    if (
      eventType === 'payment.failed' ||
      eventType === 'payment.cancelled' ||
      eventType === 'payment.expired'
    ) {
      await failPassPayment({
        userId,
        txId,
        reason: `Dodo Payments: ${eventType}`,
      });
      return NextResponse.json({ received: true, status: 'FAILED' });
    }

    return NextResponse.json({ received: true, eventType });
  } catch (err) {
    console.error('[dodo webhook processing]', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
