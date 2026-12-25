import { isDeepStrictEqual } from 'node:util';
import { sameSchema, validSchema } from './schema.mjs';

export class ReleaseError extends Error {}

class CommittedError extends ReleaseError {}

// A directory fsync may fail after rename. Acknowledge the failure, but never start a
// different release over the record that is already visible to the next operator.
function commit(store, state) {
  try {
    store.save(state);
  } catch (error) {
    if (isDeepStrictEqual(store.read(), state)) {
      throw new CommittedError(
        'Versión verificada y registrada. Falló la sincronización del registro con el disco. Revisa su persistencia.',
      );
    }
    throw error;
  }
}

function requireSchema(expected, actual) {
  if (!sameSchema(expected, actual)) {
    throw new ReleaseError(
      'La pareja o el esquema de las bases no coincide con la versión registrada.',
    );
  }
}

async function activate(stack, expected, previous) {
  await stack.start();
  const schema = stack.schema();
  if (!validSchema(schema))
    throw new ReleaseError('Falta el esquema tras iniciar las aplicaciones.');
  if (expected) requireSchema(expected, schema);
  if (previous && previous.pairId !== schema.pairId) {
    throw new ReleaseError('Cambió la pareja de bases durante el despliegue.');
  }
  await stack.verify();
  requireSchema(schema, stack.schema());
  await stack.allowTraffic();
  return schema;
}

async function close(stack) {
  try {
    await stack.stop();
  } catch {
    throw new ReleaseError(
      'No se pudo confirmar el cierre. Aísla el tráfico y revisa la operación pendiente.',
    );
  }
}

// The caller holds the host lock. Only a fully verified release may replace the committed one.
export async function changeRelease({ action, store, open, candidate, isolate }) {
  const state = store.read();
  const { current, previous, pending } = state;
  const recovering = action === 'recover';
  if (pending && !recovering)
    throw new ReleaseError('Hay una operación pendiente. Revisa el estado y usa recover.');
  if (recovering && pending) {
    // An interrupted operation may have exposed its proxy before the journal was committed.
    // Closing it cannot depend on certificates, old images or a compatible database.
    await close({ stop: isolate });
  }
  if (recovering && (!pending || !current))
    throw new ReleaseError('Falta una versión comprobada para recuperar.');
  if (action === 'rollback') {
    if (!current || !previous) throw new ReleaseError('Aún no existe una versión anterior.');
    requireSchema(previous.schema, current.schema);
  }
  const target = recovering
    ? current
    : action === 'rollback'
      ? previous
      : action === 'deploy'
        ? candidate
        : null;
  if (!target)
    throw new ReleaseError('Elige deploy, rollback o recover con las referencias apropiadas.');

  // Resolve all dependencies before closing ingress. Recovery must also work with GHCR offline.
  const next = open(target);
  await next.prepare(action === 'deploy');
  const fallback = current && !recovering ? open(current) : null;
  if (fallback) await fallback.prepare(false);
  const installed = fallback ?? next;
  if (current) requireSchema(current.schema, installed.schema());
  next.checkInputs?.();
  fallback?.checkInputs?.();
  if (!recovering) store.save({ ...state, pending: target });

  try {
    if (!recovering) await installed.stop();
    if (current) requireSchema(current.schema, installed.schema());
    const schema = await activate(next, target.schema, current?.schema);
    commit(store, {
      current: { ...target, schema },
      previous: recovering ? previous : current,
      pending: null,
    });
    return;
  } catch (error) {
    if (error instanceof CommittedError) throw error;
    next.report?.(error);
    await close(next);
  }

  if (fallback) {
    try {
      // A failed migration may have committed changes even when Compose never became healthy.
      requireSchema(current.schema, fallback.schema());
      await activate(fallback, current.schema);
      commit(store, state);
    } catch (error) {
      if (error instanceof CommittedError) throw error;
      fallback.report?.(error);
      await close(fallback);
      throw new ReleaseError(
        'La operación sigue pendiente. Revisa las bases y la versión anterior con los servicios detenidos.',
      );
    }
    throw new ReleaseError('Falló el cambio. Versión anterior verificada y de nuevo en servicio.');
  }
  throw new ReleaseError(
    'Operación pendiente con las aplicaciones detenidas. Revisa el primer arranque o la recuperación.',
  );
}
