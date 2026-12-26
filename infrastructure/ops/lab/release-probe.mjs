import { createHash, randomUUID } from 'node:crypto';
import { request as https } from 'node:https';

// Keep credentials in memory and off command lines. This client never follows redirects.
export function loopback(port, ca) {
  return async (path, { method = 'GET', headers = {}, body } = {}) => {
    const data = body ? JSON.stringify(body) : undefined;
    const response = await new Promise((resolve, reject) => {
      const req = https(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          agent: false,
          ca,
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
          signal: AbortSignal.timeout(6000),
          headers: data
            ? {
                ...headers,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data),
              }
            : headers,
        },
        resolve,
      );
      req.on('error', reject);
      req.end(data);
    });
    const chunks = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) throw new Error('Respuesta de laboratorio demasiado grande.');
      chunks.push(chunk);
    }
    return {
      status: response.statusCode,
      headers: response.headers,
      body: Buffer.concat(chunks).toString('utf8'),
    };
  };
}

function ensure(ok) {
  if (!ok) throw new Error('No se pudo verificar la respuesta de laboratorio.');
}

function object(body) {
  // JSON syntax errors can quote fragments of the session response.
  try {
    const value = JSON.parse(body);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  throw new Error('La respuesta de laboratorio no es un objeto JSON válido.');
}

function checkTransport(headers) {
  ensure(headers['strict-transport-security'] === 'max-age=31536000');
  ensure(headers['x-content-type-options'] === 'nosniff');
  ensure(headers['x-frame-options'] === 'DENY');
  ensure(headers['referrer-policy'] === 'no-referrer');
  const permissions = headers['permissions-policy']?.split(',').map((policy) => policy.trim());
  for (const feature of ['camera', 'microphone', 'geolocation', 'payment']) {
    ensure(permissions?.includes(feature + '=()'));
  }
}

export async function checkClosed(request, { main, styles }) {
  for (const path of [
    '/',
    '/login',
    main,
    styles,
    '/manifest.webmanifest',
    '/sw.js',
    '/api/users/me',
  ]) {
    const response = await request(path);
    ensure(response.status === 503);
    checkTransport(response.headers);
  }
  ensure((await request('/api/auth/login', { method: 'POST', body: {} })).status === 503);
}

export function angularAssets(page, version) {
  ensure(page.includes('<app-root>'));
  const marker = '<meta name="taskflow-lab-version" content="B">';
  ensure(version === 'B' ? page.includes(marker) : !page.includes('taskflow-lab-version'));
  const main = page.match(/<script\b[^>]*\bsrc="\/?(main-[\w-]{8}\.js)"/i)?.[1];
  const styles = page.match(/<link\b[^>]*\bhref="\/?(styles-[\w-]{8}\.css)"/i)?.[1];
  ensure(main && styles);
  return { main: '/' + main, styles: '/' + styles };
}

export async function checkWeb(request, version) {
  async function read(path, ...types) {
    const { status, headers, body } = await request(path);
    const mime = headers['content-type']?.split(';')[0].trim().toLowerCase();
    ensure(status === 200 && types.includes(mime) && body.length > 0);
    if (mime === 'text/html') {
      checkTransport(headers);
      const rules = headers['content-security-policy']?.split(';').map((rule) => rule.trim());
      ensure(rules?.includes("script-src 'self'") && rules.includes("frame-ancestors 'none'"));
    } else ensure(!/^\s*</.test(body));
    return body;
  }
  const page = await read('/login', 'text/html');
  await read('/offline.html', 'text/html');
  const { main, styles } = angularAssets(page, version);
  const js = (path) => read(path, 'application/javascript', 'text/javascript');
  const script = await js(main);
  const css = await read(styles, 'text/css');
  const manifest = await read('/manifest.webmanifest', 'application/manifest+json');
  const settings = object(manifest);
  ensure(settings.name === 'TaskFlow' && settings.start_url === '/inicio');
  const worker = await js('/sw.js');
  // A missing lazy chunk must never fall back to the SPA document.
  for (const missing of ['/absent/chunk-AB_D-X12.js', '/absent/styles-AB_D-X12.css']) {
    ensure((await request(missing)).status === 404);
  }
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([page, script, css, manifest, worker]))
    .digest('hex');
  return { main, fingerprint };
}

// Use the same cookie protocol as Angular. Renew, never log in again across versions.
export async function startSession(request) {
  const credentials = { email: randomUUID() + '@example.org', password: randomUUID() };
  const registered = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Laboratorio', ...credentials },
  });
  ensure(registered.status === 201);
  const { id } = object(registered.body);
  ensure(typeof id === 'string' && id.length === 36);
  let cookie;
  let token;
  const authorize = () => ({ Authorization: 'Bearer ' + token });
  async function connect() {
    const res = await request(cookie ? '/api/auth/refresh' : '/api/auth/login', {
      method: 'POST',
      headers: { 'X-TaskFlow-Web': '1', ...(cookie && { Cookie: cookie }) },
      body: cookie ? {} : credentials,
    });
    ensure(res.status === 200);
    const cookies = res.headers['set-cookie'] ?? [];
    const matches = cookies.filter((c) => c.startsWith('__Host-taskflow='));
    ensure(matches.length === 1);
    const [pair, ...attributes] = matches[0].split(/;\s*/);
    ensure(/^__Host-taskflow=[A-Za-z0-9_-]{43}$/.test(pair) && pair !== cookie);
    ensure(
      ['Path=/', 'Secure', 'HttpOnly', 'SameSite=Strict'].every((item) =>
        attributes.includes(item),
      ),
    );
    ensure(!attributes.some((item) => /^domain=/i.test(item)));
    cookie = pair;
    token = object(res.body).accessToken;
    ensure(typeof token === 'string' && token.length > 0);
    const user = await request('/api/users/me', { headers: authorize() });
    ensure(user.status === 200 && object(user.body).id === id);
  }
  await connect();
  async function remove() {
    const res = await request('/api/users/me', {
      method: 'DELETE',
      headers: authorize(),
      body: { currentPassword: credentials.password },
    });
    ensure(res.status === 204);
    cookie = token = undefined;
  }
  return { renew: connect, remove };
}
