import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Wakes up the external Render worker service by pinging its /health endpoint.
 */
export async function GET() {
  const workerUrl = process.env.WORKER_URL?.trim().replace(/\/+$/, '');
  if (!workerUrl) {
    return NextResponse.json({
      ok: false,
      configured: false,
      message: 'WORKER_URL is not configured.',
    });
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${workerUrl}/health`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    return NextResponse.json({
      ok: res.ok,
      configured: true,
      status: res.status,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        configured: true,
        error: err instanceof Error ? err.message : 'Failed to reach worker',
      },
      { status: 502 }
    );
  }
}
