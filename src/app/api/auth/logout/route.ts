import { NextResponse } from 'next/server';
import { CLEAR_COOKIE_OPTIONS } from '@/lib/auth';
import { apiSuccess } from '@/lib/api-error';

export async function POST() {
  const response = apiSuccess({ message: 'Logged out successfully' });
  response.cookies.set('token', '', CLEAR_COOKIE_OPTIONS);
  return response;
}

