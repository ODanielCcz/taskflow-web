import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { createSecureContext, TLSSocket } from 'node:tls';
import { fileURLToPath } from 'node:url';
import { checkSmtp, validateSmtpConfig } from './smtp-check.mjs';

const secret = () => randomBytes(20).toString('base64url');
const valid = {
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '587',
  SMTP_AUTH: 'true',
  SMTP_TLS: 'true',
  SMTP_USER: secret(),
  SMTP_PASSWORD: secret(),
  TASKFLOW_MAIL_FROM: 'taskflow+ops@example.org',
};

test('producción exige un servidor STARTTLS, autenticación y un único remitente', () => {
  for (const host of ['127.0.0.1', '::1', 'smtp.example.org', 'mail']) {
    assert.equal(validateSmtpConfig({ ...valid, SMTP_HOST: host }), undefined);
  }
  const invalid = {
    SMTP_HOST: [
      'smtps://smtp.example',
      'a@host',
      '-bad',
      'bad..host',
      '127.0.0.1:587',
      '10.0.0.999',
    ],
    SMTP_PORT: [587, '587 ', '587.0', '+587', '465', '0', '65536'],
    SMTP_TLS: ['false', 'TRUE', true],
    SMTP_AUTH: ['false', 'TRUE', true],
    SMTP_USER: ['    ', 'user\nAUTH PLAIN', 'a\0b'],
    SMTP_PASSWORD: ['\t', 'a\rb', 'bad\0pass'],
    TASKFLOW_MAIL_FROM: [
      'Name <me@example.org>',
      'a@example.org,b@example.org',
      'me@',
      'bad..dots@example.org',
      'me@invalid',
      'n@-domain.invalid',
      'a@example.org\r\nBcc: a@example.org',
    ],
  };
  for (const [name, cases] of Object.entries(invalid)) {
    for (const value of ['', undefined, null, ...cases]) {
      assert.throws(() => validateSmtpConfig({ ...valid, [name]: value }), new RegExp(name));
    }
  }
});

const directory = mkdtempSync(join(tmpdir(), 'taskflow-smtp-'));
after(() => rmSync(directory, { recursive: true, force: true }));

const tlsDirectory = join(directory, 'tls');
execFileSync(
  'pwsh',
  [
    '-NoProfile',
    '-NonInteractive',
    '-File',
    fileURLToPath(new URL('./New-InternalTls.ps1', import.meta.url)),
    '-Directory',
    tlsDirectory,
  ],
  { stdio: 'pipe' },
);
const caFile = join(tlsDirectory, 'ca.pem');
const ca = readFileSync(caFile);
function certificate(name) {
  return createSecureContext({
    cert: readFileSync(join(tlsDirectory, name + '.pem')),
    key: readFileSync(join(tlsDirectory, name + '-key.pem')),
  });
}

const trusted = certificate('api');
const wrongName = certificate('broker');
const marker = secret();
const encode = (value) => Buffer.from(value).toString('base64');
const plain = encode('\0' + valid.SMTP_USER + '\0' + valid.SMTP_PASSWORD);
const hidden = [
  marker,
  valid.SMTP_USER,
  valid.SMTP_PASSWORD,
  valid.TASKFLOW_MAIL_FROM,
  plain,
  encode(valid.SMTP_USER),
  encode(valid.SMTP_PASSWORD),
];

async function laboratory(t, scenario, cert = trusted) {
  const commands = [];
  const password = scenario === 'challenge' ? valid.SMTP_PASSWORD.repeat(16) : valid.SMTP_PASSWORD;
  const clients = new Set();
  const server = createServer((raw) => {
    let socket = raw;
    let step = 0;
    let input = '';
    const reply = (text) => socket.write(text + '\r\n');
    const ehlo = (line) => /^EHLO \S+$/.test(line);
    const onLine = (line) => {
      if (!socket.encrypted) {
        if (ehlo(line)) {
          commands.push('EHLO');
          if (scenario === 'fragmented') {
            socket.write('250-' + marker + '\r');
            return setImmediate(() => reply('\n250 starttls'));
          }
          if (scenario === 'malformed') return reply('250-host\r\n220 STARTTLS');
          if (scenario === 'oversized') return reply('250-' + 'a'.repeat(512) + '\r\n250 STARTTLS');
          const tls = scenario === 'missing' ? 'XSTARTTLS' : 'STARTTLS';
          return reply('250-' + marker + '\r\n250-AUTH PLAIN\r\n250 ' + tls);
        }
        if (line === 'STARTTLS') {
          commands.push(line);
          if (scenario === 'refused') return reply('454 ' + marker);
          if (scenario === 'injected') return reply('220 ' + marker + '\r\n250 AUTH PLAIN');
          raw.off('data', onData);
          reply('220 ' + marker);
          if (scenario === 'stallTls') return;
          socket = new TLSSocket(raw, { isServer: true, secureContext: cert });
          socket.on('error', () => {});
          socket.on('data', onData);
          return;
        }
      } else {
        if (ehlo(line)) {
          commands.push('TLS EHLO');
          const method =
            scenario === 'login' ? 'LOGIN' : scenario === 'unsupported' ? 'XOAUTH2' : 'PLAIN LOGIN';
          return reply('250-' + marker + '\r\n250 AUTH ' + method);
        }
        if (scenario === 'challenge' && line === 'AUTH PLAIN' && step === 0) {
          commands.push(line);
          step = 1;
          return reply('334 ');
        }
        if (
          scenario === 'challenge' &&
          step === 1 &&
          line === encode('\0' + valid.SMTP_USER + '\0' + password)
        ) {
          commands.push('RESPONSE');
          return reply('235 ' + marker);
        }
        if (line === 'AUTH PLAIN ' + plain) {
          commands.push('AUTH PLAIN');
          return reply((scenario === 'rejected' ? '535 ' : '235 ') + marker);
        }
        if (line === 'AUTH LOGIN' && step === 0) {
          commands.push('AUTH LOGIN');
          step = 1;
          return reply('334 VXNlcm5hbWU6');
        }
        if (step === 1 && line === encode(valid.SMTP_USER)) {
          commands.push('USER');
          step = 2;
          return reply('334 UGFzc3dvcmQ6');
        }
        if (step === 2 && line === encode(valid.SMTP_PASSWORD)) {
          commands.push('PASSWORD');
          step = 3;
          return reply('235 ' + marker);
        }
        if (line === 'QUIT') {
          commands.push(line);
          return socket.end('221 ' + marker + '\r\n');
        }
      }
      commands.push('UNEXPECTED');
      socket.end('500 ' + marker + '\r\n');
    };
    const onData = (chunk) => {
      input += chunk.toString('latin1');
      for (let end; (end = input.indexOf('\r\n')) >= 0;) {
        const line = input.slice(0, end);
        input = input.slice(end + 2);
        onLine(line);
      }
    };
    clients.add(raw);
    raw.on('close', () => clients.delete(raw));
    raw.on('error', () => {});
    raw.on('data', onData);
    if (scenario !== 'stall') reply('220 ' + marker);
  });
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  t.after(() => {
    for (const client of clients) client.destroy();
    server.close();
  });
  const env = { ...valid, SMTP_PORT: String(server.address().port), SMTP_PASSWORD: password };
  return { env, commands };
}

const upgraded = ['EHLO', 'STARTTLS', 'TLS EHLO'];
const options = { ca, timeoutMs: 2000 };

test('STARTTLS repite EHLO y solo permite autenticación y QUIT en el túnel', async (t) => {
  for (const mechanism of ['plain', 'login']) {
    const { env, commands } = await laboratory(t, mechanism);
    await checkSmtp(env, options);
    const auth = mechanism === 'plain' ? ['AUTH PLAIN'] : ['AUTH LOGIN', 'USER', 'PASSWORD'];
    assert.deepEqual(commands, [...upgraded, ...auth, 'QUIT']);
  }
});

test('tolera respuestas fragmentadas y separa una respuesta PLAIN larga del comando inicial', async (t) => {
  for (const scenario of ['fragmented', 'challenge']) {
    const { env, commands } = await laboratory(t, scenario);
    await checkSmtp(env, options);
    const auth = scenario === 'challenge' ? ['AUTH PLAIN', 'RESPONSE'] : ['AUTH PLAIN'];
    assert.deepEqual(commands, [...upgraded, ...auth, 'QUIT']);
  }
});

test('ignora AUTH previo al cifrado y rechaza ofertas TLS ausentes o alteradas', async (t) => {
  for (const scenario of [
    'missing',
    'malformed',
    'oversized',
    'refused',
    'injected',
    'unsupported',
  ]) {
    const { env, commands } = await laboratory(t, scenario);
    await assert.rejects(checkSmtp(env, options), /EHLO|TLS|AUTH/);
    const count =
      scenario === 'unsupported' ? 3 : ['refused', 'injected'].includes(scenario) ? 2 : 1;
    assert.deepEqual(commands, upgraded.slice(0, count));
  }
});

test('valida la CA y la identidad del servidor antes de autenticarse', async (t) => {
  for (const [cert, authority] of [
    [trusted, undefined],
    [wrongName, ca],
  ]) {
    const { env, commands } = await laboratory(t, 'plain', cert);
    await assert.rejects(checkSmtp(env, { ...options, ca: authority }), /TLS/);
    assert.deepEqual(commands, ['EHLO', 'STARTTLS']);
  }
});

test(
  'la espera tiene un límite incluso si el servidor calla durante STARTTLS',
  { timeout: 5000 },
  async (t) => {
    for (const scenario of ['stall', 'stallTls']) {
      const { env } = await laboratory(t, scenario);
      await assert.rejects(checkSmtp(env, { ...options, timeoutMs: 100 }), /tiempo/i);
    }
  },
);

const script = fileURLToPath(new URL('./smtp-check.mjs', import.meta.url));
async function runCli(args) {
  const result = await new Promise((resolve) => {
    execFile(
      process.execPath,
      [script, ...args],
      {
        env: { ...process.env, SMTP_HOST: 'invalid host', SMTP_PORT: '587', SMTP_TLS: 'false' },
        timeout: 5000,
      },
      (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }),
    );
  });
  assert.ok(hidden.every((item) => !(result.stdout + result.stderr).includes(item)));
  return result;
}

test('la CLI solo usa el archivo explícito y evita registrar respuestas y credenciales', async (t) => {
  const file = join(directory, 'test.env');
  for (const scenario of ['plain', 'rejected']) {
    const { env, commands } = await laboratory(t, scenario);
    writeFileSync(
      file,
      Object.entries(env)
        .map(([k, v]) => k + '=' + v)
        .join('\n'),
      { mode: 0o600 },
    );
    const { code, stdout, stderr } = await runCli([
      '--env-file',
      file,
      '--ca-file',
      caFile,
      '--timeout-ms',
      '2500',
    ]);
    if (scenario === 'plain') {
      assert.equal(code, 0);
      assert.match(stdout, /STARTTLS/);
      assert.equal(stderr, '');
      assert.deepEqual(commands, [...upgraded, 'AUTH PLAIN', 'QUIT']);
    } else {
      assert.equal(code, 1);
      assert.match(stderr, /autenticación/);
      assert.equal(stdout, '');
      assert.deepEqual(commands, [...upgraded, 'AUTH PLAIN']);
    }
  }
});

test('la CLI no resuelve valores desde el entorno del proceso ni acepta argumentos de credenciales', async () => {
  const file = join(directory, 'missing.env');
  const config = { ...valid, SMTP_PASSWORD: '' };
  delete config.SMTP_PORT;
  writeFileSync(
    file,
    Object.entries(config)
      .map(([k, v]) => k + '=' + v)
      .join('\n'),
    { mode: 0o600 },
  );
  for (const args of [[], ['--env-file', file], ['--password', 'unsupported']]) {
    const { code, stdout, stderr } = await runCli(args);
    assert.equal(code, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /--env-file|SMTP_PORT/);
    assert.ok(!stderr.includes('unsupported'));
  }
});
