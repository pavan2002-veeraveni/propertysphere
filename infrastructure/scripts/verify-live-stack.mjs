// Live Multi-Service Stack Smoke Verification
// Verifies FastAPI (:8000), Express (:4000), Next.js (:3000), and PostgreSQL (:55432) working together.

async function assertOk(url, init) {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}: ${text}`);
  }
  return text;
}

async function main() {
  console.log('1. Checking FastAPI analytics health...');
  const pyHealth = JSON.parse(await assertOk('http://127.0.0.1:8000/analytics/v1/health'));
  console.log('   FastAPI:', pyHealth);

  console.log('2. Checking Express backend health & dependencies...');
  const apiHealth = JSON.parse(await assertOk('http://127.0.0.1:4000/api/v1/health'));
  console.log('   Express:', apiHealth);
  if (apiHealth.data.dependencies.postgres !== 'connected' || apiHealth.data.dependencies.analytics !== 'connected') {
    throw new Error(`Expected postgres & analytics connected, got ${JSON.stringify(apiHealth.data.dependencies)}`);
  }

  console.log('2b. Checking Frontend->Backend CORS headers...');
  const corsOk = await fetch('http://127.0.0.1:4000/api/v1/listings', {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:3000',
      'Access-Control-Request-Method': 'GET',
    },
  });
  if (corsOk.headers.get('access-control-allow-origin') !== 'http://localhost:3000') {
    throw new Error('CORS preflight failed for http://localhost:3000');
  }
  const corsBad = await fetch('http://127.0.0.1:4000/api/v1/listings', {
    headers: { Origin: 'https://evil.example.com' },
  });
  if (corsBad.headers.get('access-control-allow-origin')) {
    throw new Error('CORS unexpectedly allowed evil.example.com');
  }
  console.log('   CORS allowlist verified.');

  console.log('3. Logging in as seeded Owner and verifying Express -> FastAPI -> PostgreSQL...');
  const loginRes = JSON.parse(
    await assertOk('http://127.0.0.1:4000/api/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'owner@propertysphere.local',
        password: 'PropertySphere@2026!',
      }),
    }),
  );
  const token = loginRes.data.accessToken;

  const dashRes = JSON.parse(
    await assertOk('http://127.0.0.1:4000/api/v1/analytics/dashboard', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  console.log('   Dashboard analyticsEngine:', dashRes.data.analyticsEngine, 'occupancyRate:', dashRes.data.occupancyRate);
  if (dashRes.data.analyticsEngine !== 'fastapi-live') {
    throw new Error(`Expected analyticsEngine=fastapi-live, got ${dashRes.data.analyticsEngine}`);
  }

  const geoRes = JSON.parse(
    await assertOk('http://127.0.0.1:4000/api/v1/analytics/geospatial?lat=30.2672&lng=-97.7431&radiusKm=25'),
  );
  console.log('   Geospatial source:', geoRes.source, 'count:', geoRes.data.items.length);
  if (geoRes.source !== 'fastapi') {
    throw new Error(`Expected geospatial source=fastapi, got ${geoRes.source}`);
  }

  console.log('4. Checking Next.js frontend routes...');
  for (const route of ['/', '/listings', '/login', '/register', '/forgot-password', '/owner', '/broker', '/tenant', '/facility', '/admin']) {
    const html = await assertOk(`http://127.0.0.1:3000${route}`);
    if (!html.includes('PropertySphere')) {
      throw new Error(`Route ${route} did not render PropertySphere shell`);
    }
  }
  console.log('   All 10 Next.js routes returned HTTP 200 with PropertySphere SSR HTML!');
  console.log('LIVE STACK VERIFICATION PASSED!');
}

main().catch((err) => {
  console.error('LIVE STACK VERIFICATION FAILED:', err);
  process.exit(1);
});
