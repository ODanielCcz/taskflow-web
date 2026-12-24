import { createHash } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { lstat, mkdir, open, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import {
  BackupError,
  check,
  databases,
  digest,
  projectName,
  validCounts,
  validPair,
} from './checks.mjs';

const format = 'taskflow-backup-v1';
const jsonName = 'manifest.json';
const sealName = 'manifest.sha256';
const dump = (name) => name + '.dump';
const files = [jsonName, sealName, ...databases.map(dump)];
const integrity = 'Error de integridad de la copia o del manifiesto.';
const hash = (data) => createHash('sha256').update(data).digest('hex');
const seal = (data) => hash(data) + '  ' + jsonName + '\n';

function privateEntry(info, directory = false) {
  check(
    directory ? info.isDirectory() : info.isFile() && info.nlink === 1,
    'La copia no admite enlaces ni archivos especiales.',
  );
  if (process.platform !== 'win32') {
    check(
      info.uid === process.getuid() && (info.mode & (directory ? 0o077 : 0o177)) === 0,
      'Se requieren propietario actual y permisos privados para el directorio y sus archivos.',
    );
  }
}

export async function createDirectory(dir) {
  try {
    await mkdir(dir, { mode: 0o700 });
  } catch {
    throw new BackupError(
      'No se pudo crear el directorio. Usa una ruta nueva dentro de una carpeta existente.',
    );
  }
  privateEntry(await lstat(dir), true);
}

export function writeDump(dir, name) {
  return createWriteStream(join(dir, dump(name)), { flags: 'wx', mode: 0o600, flush: true });
}

async function openPrivate(dir, file) {
  const path = join(dir, file);
  privateEntry(await lstat(path));
  const fd = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const info = await fd.stat();
    privateEntry(info);
    return { fd, info };
  } catch (error) {
    await fd.close();
    throw error;
  }
}

// Reuse the verified descriptors for the dry run and restore. Never reopen a name from the manifest.
async function* chunks({ fd, info }) {
  let position = 0;
  while (position < info.size) {
    const buffer = Buffer.allocUnsafe(Math.min(128 * 1024, info.size - position));
    const { bytesRead } = await fd.read(buffer, 0, buffer.length, position);
    check(bytesRead > 0, integrity);
    position += bytesRead;
    yield buffer.subarray(0, bytesRead);
  }
  const current = await fd.stat();
  check(current.size === info.size && current.ctimeMs === info.ctimeMs, integrity);
}

async function archive(file) {
  const sha = createHash('sha256');
  const header = Buffer.alloc(5);
  check(file.info.size > 5, integrity);
  await file.fd.read(header, 0, header.length, 0);
  check(header.toString() === 'PGDMP', integrity);
  for await (const data of chunks(file)) sha.update(data);
  return { bytes: file.info.size, sha256: sha.digest('hex') };
}

const stream = (file) => Readable.from(chunks(file), { objectMode: false });

export async function publish(dir, project, createdAt, pair, decode) {
  const manifest = { format, sourceProject: project, createdAt, ...structuredClone(pair) };
  for (const name of databases) {
    const file = await openPrivate(dir, dump(name));
    try {
      await decode(name, stream(file));
      Object.assign(manifest.databases[name], await archive(file));
    } finally {
      await file.fd.close();
    }
  }
  const data = JSON.stringify(manifest, null, 2) + '\n';
  const options = { flag: 'wx', mode: 0o600, flush: true };
  await writeFile(join(dir, jsonName), data, options);
  await writeFile(join(dir, sealName), seal(data), options);
}

function hasKeys(value, keys) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}

function validate(manifest) {
  check(
    hasKeys(manifest, [
      'format',
      'sourceProject',
      'createdAt',
      'pairId',
      'fingerprint',
      'databases',
    ]) &&
      manifest.format === format &&
      typeof manifest.sourceProject === 'string' &&
      projectName.test(manifest.sourceProject) &&
      typeof manifest.createdAt === 'string' &&
      Number.isFinite(Date.parse(manifest.createdAt)) &&
      new Date(manifest.createdAt).toISOString() === manifest.createdAt &&
      validPair(manifest) &&
      hasKeys(manifest.databases, databases),
    integrity,
  );
  for (const name of databases) {
    const db = manifest.databases[name];
    check(
      hasKeys(db, ['version', 'counts', 'bytes', 'sha256']) &&
        validCounts(name, db.counts, db.version) &&
        typeof db.sha256 === 'string' &&
        digest.test(db.sha256) &&
        Number.isSafeInteger(db.bytes) &&
        db.bytes > 5,
      integrity,
    );
  }
}

async function readSmall(dir, file) {
  const entry = await openPrivate(dir, file);
  try {
    check(entry.info.size > 0 && entry.info.size <= 64 * 1024, integrity);
    const data = [];
    for await (const chunk of chunks(entry)) data.push(chunk);
    return Buffer.concat(data);
  } finally {
    await entry.fd.close();
  }
}

export async function withVerified(dir, action) {
  privateEntry(await lstat(dir), true);
  const entries = await readdir(dir);
  check(
    entries.length === files.length && files.every((name) => entries.includes(name)),
    integrity,
  );
  const json = await readSmall(dir, jsonName);
  check((await readSmall(dir, sealName)).toString() === seal(json), integrity);
  let manifest;
  try {
    manifest = JSON.parse(json);
  } catch {
    throw new BackupError(integrity);
  }
  validate(manifest);
  const opened = {};
  try {
    for (const name of databases) {
      opened[name] = await openPrivate(dir, dump(name));
      const { sha256, bytes } = await archive(opened[name]);
      check(
        sha256 === manifest.databases[name].sha256 && bytes === manifest.databases[name].bytes,
        integrity,
      );
    }
    return await action(manifest, (name) => stream(opened[name]));
  } finally {
    await Promise.all(Object.values(opened).map(({ fd }) => fd.close()));
  }
}
