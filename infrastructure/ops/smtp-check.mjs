import { once } from 'node:events';
import { readFileSync, statSync } from 'node:fs';
import { createConnection, isIP } from 'node:net';
import { connect as startTls, checkServerIdentity } from 'node:tls';
import { pathToFileURL } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';

class SmtpCheckError extends Error {}

function dnsName(value) {
  const labels = value.split('.');
  return (
    value.length <= 253 &&
    /[a-z]/i.test(labels.at(-1)) &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

function mailbox(value) {
  if (typeof value !== 'string' || value.length > 254) return false;
  const parts = value.split('@');
  const [local, domain] = parts;
  return (
    parts.length === 2 &&
    local.length <= 64 &&
    domain.includes('.') &&
    dnsName(domain) &&
    local.split('.').every((part) => /^[\w!#$%&'*+/=?^\x60{|}~-]+$/.test(part))
  );
}

export function validateSmtpConfig(env) {
  const { SMTP_HOST: host, SMTP_PORT: port } = env;
  if (typeof host !== 'string' || host.includes('%') || !(isIP(host) || dnsName(host)))
    throw new SmtpCheckError('SMTP_HOST requiere un nombre DNS o una dirección IP.');
  if (
    typeof port !== 'string' ||
    !/^[1-9]\d{0,4}$/.test(port) ||
    Number(port) > 65535 ||
    port === '465'
  )
    throw new SmtpCheckError('SMTP_PORT debe ser un puerto de STARTTLS válido, por ejemplo 587.');
  if (env.SMTP_TLS !== 'true')
    throw new SmtpCheckError('Producción requiere STARTTLS con SMTP_TLS=true.');
  if (env.SMTP_AUTH !== 'true') throw new SmtpCheckError('Producción requiere SMTP_AUTH=true.');
  for (const key of ['SMTP_USER', 'SMTP_PASSWORD']) {
    const value = env[key];
    if (
      typeof value !== 'string' ||
      !value.trim() ||
      !value.isWellFormed() ||
      /\p{Cc}/u.test(value)
    )
      throw new SmtpCheckError(key + ' debe tener un valor válido sin caracteres de control.');
  }
  if (!mailbox(env.TASKFLOW_MAIL_FROM))
    throw new SmtpCheckError(
      'TASKFLOW_MAIL_FROM requiere una única dirección de correo sin nombre visible.',
    );
}

// No pipelining. Consume exactly one bounded reply, leaving no plaintext for the TLS handoff.
async function reply(socket, expected) {
  let pending = '';
  const lines = [];
  for await (const bytes of socket.iterator({ destroyOnReturn: false })) {
    pending += bytes.toString('latin1');
    for (let end; (end = pending.indexOf('\r\n')) >= 0;) {
      if (end > 510 || lines.length >= 64) throw new Error();
      const line = /^(\d{3})(?:([ -])([^\r\n]*))?$/.exec(pending.slice(0, end));
      if (!line || Number(line[1]) !== expected) throw new Error();
      pending = pending.slice(end + 2);
      lines.push(line[3] ?? '');
      if (line[2] !== '-') {
        if (pending.length) throw new Error();
        return lines;
      }
    }
    if (pending.length >= 512) throw new Error();
  }
  throw new Error();
}

function command(socket, text, code) {
  socket.write(text + '\r\n');
  return reply(socket, code);
}

async function ehlo(socket) {
  const ip = socket.localAddress;
  const literal = isIP(ip) === 6 ? 'IPv6:' + ip : ip;
  const lines = await command(socket, 'EHLO [' + literal + ']', 250);
  return lines.slice(1).map((line) => line.toUpperCase());
}

const base64 = (text) => Buffer.from(text, 'utf8').toString('base64');

async function authenticate(socket, capabilities, env) {
  const methods = capabilities
    .filter((line) => /^AUTH[ =]/.test(line))
    .flatMap((line) => line.slice(5).split(/[ \t]+/));
  const { SMTP_USER: user, SMTP_PASSWORD: password } = env;
  if (methods.includes('PLAIN')) {
    const token = base64('\0' + user + '\0' + password);
    if (token.length + 'AUTH PLAIN \r\n'.length <= 512) {
      await command(socket, 'AUTH PLAIN ' + token, 235);
    } else {
      await command(socket, 'AUTH PLAIN', 334);
      await command(socket, token, 235);
    }
  } else if (methods.includes('LOGIN')) {
    await command(socket, 'AUTH LOGIN', 334);
    await command(socket, base64(user), 334);
    await command(socket, base64(password), 235);
  } else {
    throw new Error();
  }
}

export async function checkSmtp(env, { ca, timeoutMs = 10000 } = {}) {
  validateSmtpConfig(env);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000)
    throw new SmtpCheckError('El límite de tiempo debe estar entre 1 y 120000 ms.');
  if (ca !== undefined && (!(Buffer.isBuffer(ca) || typeof ca === 'string') || !ca.length))
    throw new SmtpCheckError('La CA indicada no es válida.');

  const host = env.SMTP_HOST;
  let stage = 'saludo SMTP';
  let socket;
  let expired = false;
  const deadline = setTimeout(() => {
    expired = true;
    socket.destroy(new Error());
  }, timeoutMs);

  try {
    socket = createConnection({ host, port: Number(env.SMTP_PORT) });
    await reply(socket, 220);
    stage = 'EHLO inicial';
    const offered = await ehlo(socket);
    stage = 'STARTTLS';
    if (!offered.includes('STARTTLS')) throw new Error();
    await command(socket, 'STARTTLS', 220);

    stage = 'negociación y certificado TLS';
    socket = startTls({
      socket,
      host,
      servername: isIP(host) ? undefined : host,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      ca,
      checkServerIdentity: (_, cert) => checkServerIdentity(host, cert),
    });
    await once(socket, 'secureConnect');
    if (!socket.authorized) throw new Error();

    // RFC 3207 discards all capabilities learned before the secure channel.
    stage = 'EHLO tras STARTTLS';
    const capabilities = await ehlo(socket);
    stage = 'autenticación SMTP (AUTH PLAIN o LOGIN)';
    await authenticate(socket, capabilities, env);
    stage = 'QUIT';
    await command(socket, 'QUIT', 221);
  } catch {
    // Transport and provider errors can include credentials, host names or reply text.
    throw new SmtpCheckError(
      expired ? 'Se agotó el tiempo de comprobación SMTP.' : 'Falló la fase de ' + stage + '.',
    );
  } finally {
    clearTimeout(deadline);
    socket?.destroy();
  }
}

function readLocalFile(file) {
  const stat = statSync(file);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error();
  return readFileSync(file);
}

function input() {
  let args;
  try {
    const { values } = parseArgs({
      options: {
        'env-file': { type: 'string' },
        'ca-file': { type: 'string' },
        'timeout-ms': { type: 'string', default: '10000' },
      },
    });
    if (!values['env-file'] || values['ca-file'] === '' || !/^[1-9]\d*$/.test(values['timeout-ms']))
      throw new Error();
    args = values;
  } catch {
    throw new SmtpCheckError(
      'Usa node infrastructure/ops/smtp-check.mjs --env-file archivo [--ca-file CA.pem] [--timeout-ms ms]',
    );
  }
  try {
    return {
      env: parseEnv(readLocalFile(args['env-file']).toString('utf8')),
      ca: args['ca-file'] ? readLocalFile(args['ca-file']) : undefined,
      timeoutMs: Number(args['timeout-ms']),
    };
  } catch {
    throw new SmtpCheckError('No se pudo leer el archivo de entorno o de CA.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { env, ca, timeoutMs } = input();
    await checkSmtp(env, { ca, timeoutMs });
    process.stdout.write('STARTTLS y autenticación SMTP verificados. Cero mensajes enviados.\n');
  } catch (error) {
    const message = error instanceof SmtpCheckError ? error.message : 'Falló la comprobación SMTP.';
    process.stderr.write(message + '\n');
    process.exitCode = 1;
  }
}
