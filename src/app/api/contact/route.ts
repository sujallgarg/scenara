import { NextResponse } from 'next/server';

const CONTACT_TARGET_EMAIL = 'sujalgarg1207@gmail.com';

export async function GET() {
  const mailtoUrl = `mailto:${CONTACT_TARGET_EMAIL}?subject=${encodeURIComponent('Scenara Support / Inquiry')}`;
  return NextResponse.redirect(mailtoUrl, 302);
}
