import { createHash } from 'node:crypto';
import { digest, services, validPair } from '../backup/checks.mjs';

// An unpaired database with user objects is never a first installation.
const stateSql = `
  SELECT json_build_object(
    'database', current_database(), 'primary', NOT pg_is_in_recovery(),
    'paired', EXISTS (SELECT FROM pg_catalog.pg_tables
                      WHERE schemaname='taskflow_transfer' AND tablename='pair'),
    'migrated', EXISTS (SELECT FROM pg_catalog.pg_tables
                        WHERE schemaname='public' AND tablename='flyway_schema_history'),
    'empty', NOT EXISTS (SELECT FROM pg_catalog.pg_namespace
                         WHERE nspname NOT IN ('public','information_schema') AND nspname !~ '^pg_')
             AND NOT EXISTS (SELECT FROM pg_catalog.pg_class WHERE relnamespace='public'::regnamespace)
             AND NOT EXISTS (SELECT FROM pg_catalog.pg_depend
                             WHERE refclassid='pg_namespace'::regclass AND refobjid='public'::regnamespace)
             AND NOT EXISTS (SELECT FROM pg_catalog.pg_largeobject_metadata)
             AND NOT EXISTS (SELECT FROM pg_catalog.pg_extension WHERE extname<>'plpgsql')
  );`;

// Scalar subqueries reject duplicate pair rows. Exclude installer, clock and elapsed time.
// Use arrays in installation order to avoid ambiguities in delimiters or JSON object key order.
const metadataSql = `
  SELECT json_build_object(
    'pairId', (SELECT id FROM taskflow_transfer.pair),
    'ready', (SELECT ready FROM taskflow_transfer.pair),
    'fingerprint', (SELECT encode(sha256(convert_to(fingerprint,'UTF8')),'hex')
                    FROM taskflow_transfer.pair),
    'history', (SELECT json_agg(json_build_array(
      installed_rank, version, type, script, description, checksum, success
    ) ORDER BY installed_rank) FROM public.flyway_schema_history)
  );`;

function read(query, service, sql) {
  try {
    const data = JSON.parse(query(service, sql));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    // Subprocess and JSON exceptions may include SQL or raw data.
  }
  throw new Error('No se pudo comprobar el esquema de PostgreSQL en ' + service + '.');
}

// Both TaskFlow histories consist of consecutive, versioned SQL migrations from V1.
function migration(row, index) {
  if (!Array.isArray(row) || row.length !== 7) return false;
  const [rank, version, type, script, description, checksum, success] = row;
  return (
    rank === index + 1 &&
    version === String(rank) &&
    type === 'SQL' &&
    typeof script === 'string' &&
    script.startsWith('V' + version + '__') &&
    /^V[1-9]\d*__.+\.sql$/.test(script) &&
    typeof description === 'string' &&
    description.trim().length > 0 &&
    Number.isInteger(checksum) &&
    checksum >= -2147483648 &&
    checksum <= 2147483647 &&
    success === true
  );
}

function database(query, name) {
  const service = services[name];
  const state = read(query, service, stateSql);
  if (state.database !== name || state.primary !== true)
    throw new Error('Comprueba la base primaria de ' + service + '.');
  if (state.empty === true && state.paired === false && state.migrated === false) return null;
  if (state.empty !== false || state.paired !== true || state.migrated !== true)
    throw new Error('Base sin pareja o sin historial de Flyway en ' + service + '.');

  const data = read(query, service, metadataSql);
  if (data.ready !== true || !validPair(data))
    throw new Error('La identidad de traslado no está lista en ' + service + '.');
  const { pairId, fingerprint, history } = data;
  if (!Array.isArray(history) || !history.length || !history.every(migration))
    throw new Error('Historial de Flyway incompleto o inválido en ' + service + '.');
  return {
    pairId,
    fingerprint,
    hash: createHash('sha256').update(JSON.stringify(history)).digest('hex'),
  };
}

// No journal yet. A valid live pair can be adopted without rewriting its metadata.
// V12 is the one legacy cutover documented before the split into two databases.
export async function initializeDatabases(query, transfer) {
  const source = read(query, 'db', stateSql);
  if (
    source.database === 'taskflow' &&
    source.primary === true &&
    source.paired === false &&
    source.migrated === true &&
    source.empty === false &&
    database(query, 'notifications') === null
  ) {
    const legacy = read(
      query,
      'db',
      `SELECT json_build_object(
      'legacyTables',to_regclass('public.notification_inbox') IS NOT NULL
                   AND to_regclass('public.notification_delivery') IS NOT NULL,
      'history',(SELECT json_agg(json_build_array(installed_rank, version, type, script, description,
                 checksum, success) ORDER BY installed_rank) FROM public.flyway_schema_history)
      );`,
    );
    if (
      legacy.legacyTables === true &&
      Array.isArray(legacy.history) &&
      legacy.history.length === 12 &&
      legacy.history.every(migration)
    )
      return transfer();
    throw new Error('El traslado desde V12 requiere todas las migraciones y tablas de origen.');
  }
  if (readSchema(query) === null) await transfer();
}

export function readSchema(query) {
  const api = database(query, 'taskflow');
  const worker = database(query, 'notifications');
  if (!api && !worker) return null;
  if (!api || !worker || api.pairId !== worker.pairId || api.fingerprint !== worker.fingerprint)
    throw new Error('Las bases no forman una pareja de TaskFlow lista para el despliegue.');
  return { pairId: api.pairId, api: api.hash, notifications: worker.hash };
}

const fields = ['pairId', 'api', 'notifications'];

export function validSchema(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === fields.length &&
    fields.every((key) => {
      const property = Object.getOwnPropertyDescriptor(value, key);
      return property?.enumerable && typeof property.value === 'string';
    }) &&
    validPair({ pairId: value.pairId, fingerprint: null }) &&
    digest.test(value.api) &&
    digest.test(value.notifications)
  );
}

export function sameSchema(a, b) {
  return validSchema(a) && validSchema(b) && fields.every((key) => a[key] === b[key]);
}
