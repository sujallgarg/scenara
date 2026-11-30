import { strict as assert } from 'node:assert';
import { NextRequest } from 'next/server';
import { POST as registerHandler } from '../src/app/api/auth/register/route';
import { POST as loginHandler } from '../src/app/api/auth/login/route';
import { POST as logoutHandler } from '../src/app/api/auth/logout/route';
import { GET as meHandler } from '../src/app/api/auth/me/route';
import { GET as simulationsHandler } from '../src/app/api/simulations/route';
import { GET as streamHandler } from '../src/app/api/simulations/[id]/stream/route';
import { middleware } from '../src/middleware';
import { prisma } from '../src/lib/prisma';
import { verifyToken } from '../src/lib/auth';

async function runAuthVerification() {
  console.log('🚀 Starting Scenara Production Authentication & Security Verification...\n');

  const testEmail = `auth-check-${Date.now()}@scenara.test`;
  const testPassword = 'Password123!@#';
  const testName = 'Auth Verification User';
  let userId: string = '';
  let jwtToken: string = '';

  try {
    // 1. Verify Unauthenticated protected requests are blocked
    console.log('1. Checking unauthenticated access to protected endpoints...');
    const unauthReq = new NextRequest('http://localhost:3000/api/simulations');
    const middlewareRes = await middleware(unauthReq);
    assert.equal(middlewareRes.status, 401, 'Middleware must return 401 for unauthenticated /api/simulations');
    
    const unauthBillingReq = new NextRequest('http://localhost:3000/api/billing');
    const billingRes = await middleware(unauthBillingReq);
    assert.equal(billingRes.status, 401, 'Middleware must return 401 for unauthenticated /api/billing');

    const unauthMeReq = new NextRequest('http://localhost:3000/api/auth/me');
    const meRes = await meHandler(unauthMeReq);
    assert.equal(meRes.status, 401, 'GET /api/auth/me must return 401 for unauthenticated request');
    console.log('   ✓ Unauthenticated requests return 401 as expected (no leaking)\n');

    // 2. Verify User Registration with secure HttpOnly cookie
    console.log('2. Testing user registration and HttpOnly cookie generation...');
    const regReq = new NextRequest('http://localhost:3000/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: testPassword, name: testName }),
      headers: { 'Content-Type': 'application/json' },
    });
    const regRes = await registerHandler(regReq);
    assert.equal(regRes.status, 201, 'Registration should return 201 Created');
    const regData = await regRes.json();
    assert.ok(regData.token, 'Registration must return a valid JWT token');
    assert.ok(regData.user.id, 'Registration must return created user ID');
    
    // Verify HttpOnly cookie set in registration response
    const regCookie = regRes.cookies.get('token');
    assert.ok(regCookie?.value, 'Registration must set the token cookie');
    assert.equal(regCookie.value, regData.token, 'Cookie token must match payload JWT');
    assert.equal(regCookie.httpOnly, true, 'Registration cookie must be HttpOnly');
    assert.equal(String(regCookie.sameSite).toLowerCase(), 'lax', 'Registration cookie must have SameSite=Lax');
    assert.equal(regCookie.path, '/', 'Registration cookie path must be /');
    
    userId = regData.user.id;
    jwtToken = regData.token;
    console.log('   ✓ Registration succeeds with valid JWT and secure HttpOnly cookie\n');

    // 3. Verify User Login with secure HttpOnly cookie
    console.log('3. Testing user login and HttpOnly cookie generation...');
    const loginReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: testEmail, password: testPassword }),
      headers: { 'Content-Type': 'application/json' },
    });
    const loginRes = await loginHandler(loginReq);
    assert.equal(loginRes.status, 200, 'Login should return 200 OK');
    const loginData = await loginRes.json();
    assert.ok(loginData.token, 'Login must return a valid JWT token');
    const loginCookie = loginRes.cookies.get('token');
    assert.ok(loginCookie?.value, 'Login must set the token cookie');
    assert.equal(loginCookie.value, loginData.token, 'Cookie token must match login JWT');
    assert.equal(loginCookie.httpOnly, true, 'Login cookie must be HttpOnly');
    assert.equal(String(loginCookie.sameSite).toLowerCase(), 'lax', 'Login cookie must have SameSite=Lax');
    assert.equal(loginCookie.path, '/', 'Login cookie path must be /');
    console.log('   ✓ Login succeeds with valid JWT and secure HttpOnly cookie\n');

    // 4. Verify GET /api/auth/me with HttpOnly Cookie
    console.log('4. Testing GET /api/auth/me with Cookie credentials...');
    const cookieMeReq = new NextRequest('http://localhost:3000/api/auth/me', {
      headers: { cookie: `token=${jwtToken}` },
    });
    const cookieMeRes = await meHandler(cookieMeReq);
    assert.equal(cookieMeRes.status, 200, 'GET /api/auth/me should return 200 OK with Cookie');
    const cookieMeData = await cookieMeRes.json();
    assert.equal(cookieMeData.user.id, userId, 'User ID must match registered user');
    assert.equal(cookieMeData.user.email, testEmail, 'User email must match registered email');
    console.log('   ✓ GET /api/auth/me correctly authenticates via HttpOnly session cookie\n');

    // 5. Verify GET /api/simulations with HttpOnly Cookie via Middleware
    console.log('5. Testing GET /api/simulations with Cookie through Middleware...');
    const simCookieReq = new NextRequest('http://localhost:3000/api/simulations', {
      headers: { cookie: `token=${jwtToken}` },
    });
    const mwRes = await middleware(simCookieReq);
    assert.notEqual(mwRes.status, 401, 'Middleware must allow valid cookie token');

    const simRes = await simulationsHandler(simCookieReq);
    assert.equal(simRes.status, 200, 'GET /api/simulations should return 200 OK with Cookie');
    const simData = await simRes.json();
    assert.ok(Array.isArray(simData.simulations), 'Simulations response must contain array');
    console.log('   ✓ GET /api/simulations successfully authorized via Cookie\n');

    // 6. Verify SSE Stream authentication: REJECT URL query param, ALLOW Cookie
    console.log('6. Testing SSE simulation stream security (query param disabled, cookie required)...');
    const sim = await prisma.simulation.create({
      data: {
        userId,
        title: 'Auth SSE Test Simulation',
        domain: 'Tech',
        scenarioPrompt: 'Testing SSE authentication',
        agentCount: 5,
        totalRounds: 2,
        status: 'RUNNING',
      },
    });

    // Test SSE with ?token= query param - MUST BE REJECTED WITH 401
    const sseQueryReq = new NextRequest(`http://localhost:3000/api/simulations/${sim.id}/stream?token=${jwtToken}`);
    const sseQueryRes = await streamHandler(sseQueryReq, { params: Promise.resolve({ id: sim.id }) });
    assert.equal(sseQueryRes.status, 401, 'SSE stream MUST reject query parameter ?token= for security');
    console.log('   ✓ SSE stream rejects URL query parameter ?token= with 401 (Preventing URL token leak)');

    // Test SSE with Cookie - MUST SUCCEED WITH 200
    const sseCookieReq = new NextRequest(`http://localhost:3000/api/simulations/${sim.id}/stream`, {
      headers: { cookie: `token=${jwtToken}` },
    });
    const sseCookieRes = await streamHandler(sseCookieReq, { params: Promise.resolve({ id: sim.id }) });
    assert.equal(sseCookieRes.status, 200, 'SSE stream MUST authenticate via HttpOnly Cookie');
    assert.equal(sseCookieRes.headers.get('Content-Type'), 'text/event-stream', 'Must return text/event-stream');
    console.log('   ✓ SSE stream authenticates seamlessly via HttpOnly Cookie\n');

    // 7. Verify POST /api/auth/logout clears the session cookie
    console.log('7. Testing server-side logout...');
    const logoutRes = await logoutHandler();
    assert.equal(logoutRes.status, 200);
    const logoutCookie = logoutRes.cookies.get('token');
    assert.ok(logoutCookie, 'Logout response must set token cookie');
    assert.equal(logoutCookie.value, '', 'Logout cookie must have empty value');
    assert.equal(logoutCookie.maxAge, 0, 'Logout cookie must have maxAge: 0 to expire immediately');
    assert.equal(logoutCookie.httpOnly, true, 'Logout cookie must maintain HttpOnly attribute');
    console.log('   ✓ Server-side logout cleanly clears HttpOnly session cookie\n');

    // 8. Verify token verification helper and cryptographic tampering rejection
    console.log('8. Testing cryptographic tampering and expiration rejection...');
    const verified = verifyToken(jwtToken);
    assert.ok(verified, 'Valid token must be successfully verified');
    assert.equal(verified.userId, userId);
    
    const tampered = verifyToken(jwtToken + 'tampered');
    assert.equal(tampered, null, 'Tampered token must return null');
    console.log('   ✓ Cryptographic integrity verified (tampered tokens rejected)\n');

    console.log('================================================================');
    console.log('🎉 ALL PRODUCTION AUTHENTICATION & SECURITY CHECKS PASSED (100%)');
    console.log('================================================================');
  } finally {
    // Cleanup
    if (userId) {
      await prisma.simulation.deleteMany({ where: { userId } }).catch(() => {});
      await prisma.user.delete({ where: { id: userId } }).catch(() => {});
    }
  }
}

runAuthVerification().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});


