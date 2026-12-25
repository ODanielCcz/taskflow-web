// Send exactly one HTTP/1.0 request to the proxy's private listener. No redirect handling,
// credentials or proxy environment. The shell receives the path and timeout as data.
// Base64 preserves the response bytes through Compose's UTF-8 text and trim boundary.
const request = String.raw`set -o pipefail
curl -q --noproxy '*' --http1.0 --include --silent --show-error \
  --max-time "$2" --max-filesize 2097152 "http://127.0.0.1:8081$1" | busybox base64`;

function check(condition) {
  if (!condition) throw new Error();
}

function read(compose, path, seconds, mime) {
  const encoded = compose(
    'exec',
    '-T',
    'proxy',
    'busybox',
    'sh',
    '-ec',
    request,
    'probe',
    path,
    seconds,
  );
  const bytes = Buffer.from(encoded, 'base64');
  const end = bytes.indexOf('\r\n\r\n');
  check(end > 0 && end <= 16_384);
  const [status, ...headers] = bytes.toString('latin1', 0, end).split('\r\n');
  check(/^HTTP\/1\.[01] 200(?: |$)/.test(status));
  const field = (name) => {
    const matches = headers.filter((line) => line.toLowerCase().startsWith(name + ':'));
    check(matches.length === 1);
    return matches[0].slice(name.length + 1).trim();
  };
  const type = field('content-type').split(';')[0].trim().toLowerCase();
  const body = bytes.subarray(end + 4);
  check(mime.includes(type) && body.length > 0 && body.length <= 2_097_152);
  check(field('content-length') === String(body.length));
  return body;
}

function entry(index) {
  check(/<app-root>\s*<\/app-root>/i.test(index));
  check(/<base\s+href=["']\/["']/i.test(index));
  check(/<link\s+rel=["']manifest["']\s+href=["']\/manifest\.webmanifest["']/i.test(index));
  const scripts = index.match(/<script\b[^>]*>/gi) ?? [];
  const modules = scripts.filter((tag) => /\stype=["']module["']/i.test(tag));
  check(modules.length === 1);
  const src = modules[0].match(/\ssrc=["']\/?(main-[\w-]{8,64}\.js)["']/);
  check(src);
  // Angular emits a regular link and a noscript fallback to the same stylesheet.
  const links = index.match(/<link\b[^>]*>/gi) ?? [];
  const styles = links
    .filter((tag) => /\srel=["']stylesheet["']/i.test(tag))
    .map((tag) => {
      const href = tag.match(/\shref=["']\/?(styles-[\w-]{8,64}\.css)["']/);
      check(href);
      return '/' + href[1];
    });
  check(new Set(styles).size === 1);
  return { script: '/' + src[1], stylesheet: styles[0] };
}

function checkIcon(manifest, size, load) {
  const path = '/icons/taskflow-' + size + '.png';
  check(
    manifest.icons.some(
      (icon) => icon.src === path && icon.sizes === size + 'x' + size && icon.type === 'image/png',
    ),
  );
  const data = load(path, ['image/png']);
  check(data.length > 24 && data.toString('hex', 0, 8) === '89504e470d0a1a0a');
  check(data.toString('ascii', 12, 16) === 'IHDR');
  check(data.readUInt32BE(16) === size && data.readUInt32BE(20) === size);
}

function verifyAssets(compose, timeoutMs) {
  const seconds = String(Math.ceil(timeoutMs / 1000));
  const load = (path, mime) => read(compose, path, seconds, mime);
  const text = (path, mime) => new TextDecoder('utf-8', { fatal: true }).decode(load(path, mime));
  const js = (path) => {
    const data = text(path, ['application/javascript', 'text/javascript']);
    check(!/^\s*</.test(data));
    return data;
  };

  const index = text('/', ['text/html']);
  const { script, stylesheet } = entry(index);
  check(text('/login', ['text/html']) === index);
  const css = text(stylesheet, ['text/css']);
  check(!/^\s*</.test(css) && /\{[^{}]*:[^{}]+\}/.test(css));
  const bundle = js(script);
  check(bundle.includes('app-root') && bundle.includes('/sw.js'));
  const manifest = JSON.parse(text('/manifest.webmanifest', ['application/manifest+json']));
  check(manifest.name === 'TaskFlow' && manifest.start_url === '/inicio' && manifest.scope === '/');
  check(manifest.display === 'standalone' && Array.isArray(manifest.icons));
  const worker = js('/sw.js');
  check(/self\.addEventListener\(['"]install['"]/.test(worker));
  check(/self\.addEventListener\(['"]fetch['"]/.test(worker) && worker.includes('/offline.html'));
  check(text('/offline.html', ['text/html']).includes('/offline.js'));
  check(js('/offline.js').includes('/drafts.js'));
  check(js('/drafts.js').includes('export function listDrafts'));
  for (const size of [192, 512]) checkIcon(manifest, size, load);
}

export function verifyWeb(compose, timeoutMs = 5000) {
  try {
    check(Number.isInteger(timeoutMs) && timeoutMs > 0 && timeoutMs <= 30_000);
    verifyAssets(compose, timeoutMs);
  } catch {
    // Both JSON syntax errors and process failures can include the raw response.
    throw new Error('No se pudo validar la web de TaskFlow.');
  }
}
