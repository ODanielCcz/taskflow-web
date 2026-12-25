import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { validImages } from '../validate-production.mjs';
import { healthHost } from './health.mjs';
import { validSchema } from './schema.mjs';

const windows = process.platform === 'win32';
const shape = (obj, keys) =>
  obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length &&
  keys.every((key) => Object.hasOwn(obj, key));

function check(ok) {
  if (!ok)
    throw new Error(
      'Comprueba el estado, las imágenes y la configuración archivada del despliegue.',
    );
}

export function configurationFingerprint(folder) {
  const hash = createHash('sha256');
  function add(path) {
    const name = join(folder, path);
    const info = lstatSync(name);
    if (info.isDirectory()) {
      for (const entry of readdirSync(name).sort()) add(join(path, entry));
      return;
    }
    check(info.isFile());
    const digest = createHash('sha256').update(readFileSync(name)).digest('hex');
    hash.update(JSON.stringify([path, digest]));
  }
  add('');
  return hash.digest('hex');
}

// Copy only versioned runtime configuration. Command files, private keys and interpolated
// credentials must never become part of a release or be executed from an older checkout.
function stageFiles(root, folder, host) {
  function put(relative, bytes) {
    const path = join(folder, relative);
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600, flush: true });
    chmodSync(path, 0o644);
  }
  function copy(relative) {
    const path = join(root, relative);
    const info = lstatSync(path);
    if (info.isDirectory()) {
      for (const name of readdirSync(path)) copy(join(relative, name));
      const target = join(folder, relative);
      chmodSync(target, 0o755);
    } else {
      check(info.isFile());
      put(relative, readFileSync(path));
    }
  }
  copy('compose.stack.yaml');
  copy('compose.web.yaml');
  copy('compose.release.yaml');
  const ops = 'infrastructure/ops/';
  for (const file of [
    'nginx.conf',
    'web.conf',
    'release/web-probe.conf',
    'release/maintenance.conf',
    'prometheus.yml',
    'broker/99-taskflow.conf',
    'broker/enabled_plugins',
    'alerts',
    'grafana',
    'dashboards',
    'observability',
  ])
    copy(ops + file);
  const template = readFileSync(join(folder, ops, 'observability/blackbox.yaml'), 'utf8');
  check(template.split('"localhost"').length === 3);
  put('.local/blackbox.yaml', template.replaceAll('"localhost"', JSON.stringify(host)));
}

export function releaseStore(base, repository, accepts = validImages) {
  const file = join(base, 'release-state.json');
  const history = join(base, 'releases');
  mkdirSync(history, { recursive: true, mode: 0o700 });
  check(lstatSync(history).isDirectory());

  function inputs({ images, commit, hostname }, legacy = false) {
    const names = legacy ? ['api', 'notifications'] : ['api', 'notifications', 'web'];
    check(shape(images, names) && accepts(repository, images, { legacy }));
    check(typeof commit === 'string' && /^[a-f0-9]{40}$/.test(commit));
    check(
      typeof hostname === 'string' &&
        healthHost('https://' + hostname + '/actuator/health') === hostname,
    );
  }
  function record(item, confirmed) {
    const fields = ['id', 'commit', 'hostname', 'images', 'config'];
    // Unversioned records from 4.6 are recoverable, never produced by stage().
    const legacy = item?.format === undefined;
    if (!legacy) {
      check(item.format === 2);
      fields.push('format');
    }
    if (confirmed) fields.push('schema');
    check(shape(item, fields));
    inputs(item, legacy);
    check(
      typeof item.id === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(item.id),
    );
    check(typeof item.config === 'string' && /^[a-f0-9]{64}$/.test(item.config));
    if (confirmed) check(validSchema(item.schema));
  }
  function validate(state) {
    check(shape(state, ['current', 'previous', 'pending']));
    const { current, previous, pending } = state;
    if (current !== null) record(current, true);
    if (previous !== null) {
      record(previous, true);
      check(current && previous.id !== current.id);
    }
    if (pending !== null) record(pending, Object.hasOwn(pending, 'schema'));
    return state;
  }
  function save(state) {
    const body = JSON.stringify(validate(state), null, 2) + '\n';
    const temp = file + '.' + randomUUID();
    try {
      writeFileSync(temp, body, { flag: 'wx', mode: 0o600, flush: true });
      renameSync(temp, file);
      if (!windows) {
        const fd = openSync(base, 'r');
        try {
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
      }
    } finally {
      rmSync(temp, { force: true });
    }
  }
  function read() {
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (!info) {
      check(!readdirSync(history).length);
      const empty = { current: null, previous: null, pending: null };
      save(empty);
      return empty;
    }
    check(info.isFile() && info.size <= 16384 && (windows || (info.mode & 0o077) === 0));
    try {
      return validate(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      throw new Error('El estado del despliegue es inválido. Revisa la copia protegida.');
    }
  }
  function stage(root, { images, commit, hostname }) {
    inputs({ images, commit, hostname });
    const id = randomUUID();
    const folder = join(history, id);
    mkdirSync(folder, { mode: 0o700 });
    stageFiles(root, folder, hostname);
    return { format: 2, id, commit, hostname, images, config: configurationFingerprint(folder) };
  }
  function directory(item) {
    record(item, Object.hasOwn(item, 'schema'));
    const folder = join(history, item.id);
    check(configurationFingerprint(folder) === item.config);
    const web = lstatSync(join(folder, 'compose.web.yaml'), { throwIfNoEntry: false });
    check(item.format === 2 ? web?.isFile() : !web);
    return folder;
  }
  return { read, save, stage, directory };
}
