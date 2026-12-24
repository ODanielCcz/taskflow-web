import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { BackupError, check } from './checks.mjs';

// PostgreSQL diagnostics may include data from the affected row. Never pass them to the caller.
function text(args) {
  const { status, stdout } = spawnSync('docker', args, {
    encoding: 'utf8',
    timeout: 60_000,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const tool = args.includes('psql')
    ? 'PostgreSQL'
    : args.includes('rabbitmqctl')
      ? 'RabbitMQ'
      : 'Docker';
  check(
    status === 0,
    'No se pudo consultar ' + tool + '. Revisa el contexto Docker y los servicios.',
  );
  return stdout;
}

function processFor(args, stdin, stdout) {
  const child = spawn('docker', args, { stdio: [stdin, stdout, 'ignore'] });
  const closed = once(child, 'close').then(
    ([status]) => status,
    () => -1,
  );
  return { child, closed };
}

async function transfer(args, { input, output }) {
  const { child, closed } = processFor(args, input ? 'pipe' : 'ignore', output ? 'pipe' : 'ignore');
  const stream = input ? pipeline(input, child.stdin) : pipeline(child.stdout, output);
  try {
    const [status] = await Promise.all([closed, stream]);
    if (status !== 0) throw new Error();
  } catch {
    child.kill();
    await closed;
    throw new BackupError(
      input
        ? 'pg_restore no pudo leer o restaurar la copia.'
        : 'pg_dump no pudo escribir la copia.',
    );
  }
}

async function snapshot(args, action) {
  const { child, closed } = processFor(args, 'pipe', 'pipe');
  child.stdin.on('error', () => {}); // EPIPE if psql has already aborted. Check its status below.
  const lines = createInterface({ input: child.stdout });
  const timer = setTimeout(() => child.kill(), 30_000);
  try {
    const id = await Promise.race([
      once(lines, 'line').then(([line]) => line),
      closed.then(() => ''),
    ]);
    clearTimeout(timer);
    check(
      /^[0-9a-f]+-[0-9a-f]+-[0-9]+$/i.test(id),
      'No se pudo fijar la lectura. Revisa bloqueos y actividad de los servicios.',
    );
    const result = await action(id);
    check(child.exitCode === null && child.signalCode === null, 'Se perdió el bloqueo de lectura.');
    return result;
  } finally {
    clearTimeout(timer);
    lines.close();
    child.stdin.end('ROLLBACK;\n');
    const endTimer = setTimeout(() => child.kill(), 30_000);
    const status = await closed;
    clearTimeout(endTimer);
    check(status === 0, 'Se interrumpió la lectura coordinada. Revisa bloqueos y actividad.');
  }
}

export const docker = { text, transfer, snapshot };
