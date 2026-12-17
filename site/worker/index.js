// The build embeds the original PWA shell and the current workspace in this module.
const assets = /* ASSETS */ {};
const methods = new Map([
  ['/api/learn/images/run', ['POST']], ['/api/settings', ['GET', 'POST']], ['/api/capabilities', ['GET']],
  ['/api/selection-assistant/run', ['POST']], ['/api/commands/stream', ['GET']],
  ['/api/learn/speech/run', ['POST']],
]);
const json = (message, status) => Response.json({ message }, { status, headers: { 'cache-control': 'no-store' } });

// Older Workers reject redirect: "error" before sending the request. Never follow
// a provider redirect or forward a Location header, response body or credential.
async function sendOnce(transport, url, init) {
  const response = await transport(url, { ...init, redirect: 'manual' });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new LearningFailure('endpoint');
  }
  return response;
}

async function proxy(request, env, url, user, transport) {
  const path = url.pathname;
  const run = /^\/api\/commands\/[a-z0-9-]{1,80}\/run$/.test(path);
  if (url.search || !(run ? ['POST'] : gifRoute.test(path) ? ['GET'] : methods.get(path))?.includes(request.method)) {
    return json('Unavailable operation.', 404);
  }
  const headers = new Headers();
  let body;
  if (request.method === 'POST') {
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      return json('JSON required.', 415);
    if (+request.headers.get('content-length') > 24576) return json('Input too large.', 413);
    body = new Uint8Array(24576);
    let size = 0;
    for await (const chunk of request.body ?? []) {
      if (size + chunk.byteLength > body.length) return json('Input too large.', 413);
      body.set(chunk, size);
      size += chunk.byteLength;
    }
    body = body.slice(0, size);
    headers.set('content-type', 'application/json');
  }
  if (!env.FISH_WEB_ORIGIN && !env.FISH_WEB_TOKEN) return hosted(request, env, path, user, body, transport);
  if (path === '/api/learn/speech/run') return json('Hosted speech unavailable.', 404);
  const base = new URL(env.FISH_WEB_ORIGIN);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' ||
      base.search || base.hash || base.origin === url.origin || !/^[a-f0-9]{64}$/.test(env.FISH_WEB_TOKEN ?? '')) {
    return json('Web service unavailable.', 503);
  }
  const id = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cyberfish-web:' + user));
  for (const [name, value] of Object.entries({
    authorization: 'Bearer ' + env.FISH_WEB_TOKEN,
    'x-fish-subject': Array.from(new Uint8Array(id), x => x.toString(16).padStart(2, '0')).join(''),
  })) headers.set(name, value);
  const result = await sendOnce(transport, new URL(path.slice(4), base), {
    headers, method: request.method, body, signal: request.signal,
  });
  if (!result.ok) {
    if (result.status === 409 && path === '/api/settings') return json('Settings changed. Reload before saving.', 409);
    if (result.status === 429) return json('Wait for your current task to finish.', 429);
    if (result.status === 400) return json('Check the submitted fields.', 400);
    return json('Operation unavailable. Check Settings and try again.', 503);
  }
  const type = gifRoute.test(path) ? 'image/gif' : path.endsWith('/run') || path.endsWith('/stream') ? 'text/event-stream' : 'application/json';
  if (result.headers.get('content-type')?.split(';')[0] !== type) return json('Unexpected response.', 502);
  return new Response(result.body, { headers: {
    'content-type': type === 'image/gif' ? type : type + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  } });
}

export const createWorker = transport => ({
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      const user = request.headers.get('oai-authenticated-user-id')?.trim();
      if (!user) return json('Sign in with ChatGPT.', 401);
      const origin = request.headers.get('origin');
      const site = request.headers.get('sec-fetch-site');
      if (((origin || request.method === 'POST') && origin !== url.origin) ||
          (site && !['same-origin', 'none'].includes(site))) return json('Use the Site directly.', 403);
      if (url.pathname === '/api/session' && request.method === 'GET') {
        return Response.json({ authenticated: true }, { headers: { 'cache-control': 'no-store' } });
      }
      let result;
      try { result = await proxy(request, env, url, user, transport); }
      catch { result = json('Web service unavailable.', 503); }
      // Keep the device notebook accessible during a service outage.
      if (!result.ok && url.pathname === '/api/capabilities' && request.method === 'GET') {
        return Response.json({ learning: false, speech: false, message: 'Web service unavailable.' },
          { headers: { 'cache-control': 'no-store' } });
      }
      return result;
    }
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 });
    const asset = assets[url.pathname] ?? (/\.[^/]+$/.test(url.pathname) ? null : assets['/index.html']);
    if (!asset) return new Response(null, { status: 404 });
    return new Response(request.method === 'HEAD' ? null : Uint8Array.from(atob(asset.body), ch => ch.charCodeAt(0)), {
      headers: {
        'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "base-uri 'self'; object-src 'none'; connect-src 'self'",
        'Cache-Control': /\.[a-f0-9]{8,}\.(js|css)$/.test(url.pathname) ? 'public, max-age=31536000, immutable' : 'no-cache',
      },
    });
  },
});
export default createWorker((url, init) => fetch(url, init));
