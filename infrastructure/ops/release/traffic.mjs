import { chmodSync, lstatSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function trafficGate(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!lstatSync(directory).isDirectory()) throw new Error('Directorio de mantenimiento inválido.');
  // The unprivileged Nginx process only checks the existence of this file.
  chmodSync(directory, 0o755);
  const file = join(directory, 'verified');
  return {
    close: () => rmSync(file, { force: true }),
    open: () => writeFileSync(file, '', { flag: 'wx', mode: 0o600, flush: true }),
  };
}
