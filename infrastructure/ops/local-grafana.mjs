import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

export async function grafanaJSON(url, authorization) {
  let response;
  try {
    response = await fetch(url, {
      headers: { authorization, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return null;
  }
  if (response.status === 401 || response.status === 403)
    throw new Error('Grafana rechazó las credenciales de .local/stack.env.');
  if (!response.ok) return null;
  return response.json().catch(() => null);
}

export function localGrafana(port) {
  if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535)
    throw new Error('Puerto de Grafana inválido.');
  const file = new URL('../../.local/stack.env', import.meta.url);
  const { GRAFANA_PASSWORD: password } = parseEnv(readFileSync(file, 'utf8'));
  if (!password) throw new Error('Configura GRAFANA_PASSWORD en la pila local.');
  const authorization = 'Basic ' + Buffer.from('admin:' + password).toString('base64');
  const base = 'http://127.0.0.1:' + port + '/api/';
  return (path) => grafanaJSON(base + path, authorization);
}
