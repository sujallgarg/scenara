import { jwtVerify } from 'jose/jwt/verify';

export async function verifyTokenEdge(token: string): Promise<{ userId: string; email: string } | null> {
  try {
    const rawSecret =
      process.env.JWT_SECRET ||
      (process.env.NODE_ENV === 'production' ? '' : 'fallback-dev-secret');
    if (!rawSecret) return null;
    const secret = new TextEncoder().encode(rawSecret);
    const { payload } = await jwtVerify(token, secret, { algorithms: ['HS256'] });
    if (payload.userId && payload.email) {
      return { userId: payload.userId as string, email: payload.email as string };
    }
    return null;
  } catch {
    return null;
  }
}
