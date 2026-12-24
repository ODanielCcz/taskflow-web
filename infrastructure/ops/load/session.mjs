import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:https';
import { join } from 'node:path';

// The load project uses a disposable CA and an OS-assigned loopback port.
const [, , endpoint, directory] = process.argv;
if (!/^127\.0\.0\.1:\d{1,5}$/.test(endpoint)) throw new Error('Puerto de carga inválido.');
const url = new URL('https://' + endpoint + '/api/auth/');
const ca = readFileSync(join(directory, 'ca.pem'));

async function send(action, body, status) {
  return new Promise((resolve, reject) => {
    const req = request(
      new URL(action, url),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        ca,
        rejectUnauthorized: true,
        signal: AbortSignal.timeout(15000),
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('error', reject);
        res.on('end', () => {
          if (res.statusCode !== status)
            return reject(new Error('Fallo de ' + action + ' en la pila de carga.'));
          resolve(data);
        });
      },
    );
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

const login = { email: 'bench@example.org', password: randomUUID() };
await send('register', { ...login, name: 'Carga' }, 201);
const { accessToken } = JSON.parse(await send('login', login, 200));
if (!accessToken) throw new Error('Falta la sesión de carga.');
process.stdout.write(accessToken);
