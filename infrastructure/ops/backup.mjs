import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import {
  BackupError,
  check,
  databases,
  inspect,
  projectName,
  readPair,
  services,
  withSnapshots,
} from './backup/checks.mjs';
import { docker } from './backup/docker.mjs';
import { createDirectory, publish, withVerified, writeDump } from './backup/files.mjs';

const usage = 'Uso de backup.mjs: create|restore --project NOMBRE --dir RUTA o verify --dir RUTA.';

function options([command, ...args]) {
  const expected = command === 'verify' ? ['--dir'] : ['--project', '--dir'];
  check(
    ['create', 'restore', 'verify'].includes(command) && args.length === expected.length * 2,
    usage,
  );
  const values = new Map();
  for (let i = 0; i < args.length; i += 2) {
    const [key, value] = [args[i], args[i + 1]];
    check(
      expected.includes(key) && !values.has(key) && value?.trim() && !value.startsWith('-'),
      usage,
    );
    values.set(key, value);
  }
  const project = values.get('--project');
  check(command === 'verify' || projectName.test(project), usage);
  check(
    command === 'verify' || process.platform !== 'win32',
    'Usa Linux o WSL y un sistema de archivos POSIX.',
  );
  return { command, project, dir: resolve(values.get('--dir')) };
}

function restoreCommand(ids, name) {
  return [
    'exec',
    '-i',
    ids[services[name]],
    'pg_restore',
    '--exit-on-error',
    '--no-owner',
    '--no-privileges',
  ];
}

// Decode completely, without opening a database connection.
function decode(io, ids, name, input) {
  return io.transfer([...restoreCommand(ids, name), '--file=/dev/null'], { input });
}

async function create(io, project, dir) {
  const ids = inspect(io, project);
  const pair = readPair(io, ids);
  await createDirectory(dir);
  const createdAt = new Date().toISOString();
  await withSnapshots(io, ids, async (snapshots) => {
    for (const name of databases) {
      await io.transfer(
        [
          'exec',
          ids[services[name]],
          'pg_dump',
          '-Fc',
          '--no-owner',
          '--no-privileges',
          '--no-password',
          '--lock-wait-timeout=5s',
          '--snapshot=' + snapshots[name],
          '-U',
          name,
          '-d',
          name,
        ],
        { output: writeDump(dir, name) },
      );
    }
  });
  inspect(io, project, { previous: ids });
  check(
    isDeepStrictEqual(pair, readPair(io, ids)),
    'Cambió la pareja durante la copia. Repite en otra ruta.',
  );
  await publish(dir, project, createdAt, pair, (name, input) => decode(io, ids, name, input));
}

async function restore(io, project, manifest, readDump) {
  check(project !== manifest.sourceProject, 'Usa un proyecto distinto al de origen.');
  const ids = inspect(io, project, { empty: databases });
  for (const name of databases) {
    await decode(io, ids, name, readDump(name));
  }
  let started = false;
  try {
    for (const [index, name] of databases.entries()) {
      inspect(io, project, { previous: ids, empty: databases.slice(index) });
      started = true;
      await io.transfer(
        [
          ...restoreCommand(ids, name),
          '--single-transaction',
          '--no-password',
          '-U',
          name,
          '-d',
          name,
        ],
        { input: readDump(name) },
      );
    }
    inspect(io, project, { previous: ids });
    const actual = readPair(io, ids);
    check(
      actual.pairId === manifest.pairId &&
        actual.fingerprint === manifest.fingerprint &&
        databases.every(
          (name) =>
            actual.databases[name].version === manifest.databases[name].version &&
            isDeepStrictEqual(actual.databases[name].counts, manifest.databases[name].counts),
        ),
      'La pareja o los recuentos no coinciden con el manifiesto.',
    );
  } catch (error) {
    if (!started) throw error;
    const detail = error instanceof BackupError ? error.message + ' ' : '';
    throw new BackupError(
      detail +
        'Restauración parcial o sin validar. Mantén los servicios detenidos. ' +
        'Investiga antes de repetir en otro proyecto vacío.',
    );
  }
}

export async function run(argv, io = docker) {
  const { command, project, dir } = options(argv);
  try {
    if (command === 'create') await create(io, project, dir);
    await withVerified(dir, async (manifest, readDump) => {
      if (command === 'restore') await restore(io, project, manifest, readDump);
    });
    return {
      create: 'Copia creada y verificada.',
      verify: 'Integridad de ambos archivos y del manifiesto verificada.',
      restore:
        'Pareja restaurada y validada. Mantén los servicios detenidos hasta completar la revisión.',
    }[command];
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(
      'Operación interrumpida. Revisa archivos y servicios. Mantén las aplicaciones detenidas.',
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(await run(process.argv.slice(2)));
  } catch (error) {
    console.error(
      error instanceof BackupError
        ? error.message
        : 'Error de operación. Mantén los servicios detenidos.',
    );
    process.exitCode = 1;
  }
}
