import assert from 'node:assert/strict';

function snapshot(stack) {
  return JSON.parse(
    stack.sql(`
    SELECT json_build_object(
      'rows', count(*), 'versions', sum(version),
      'activity', (SELECT count(*) FROM project_activity),
      'members', (SELECT count(*) FROM project_members),
      'heapBytes', pg_relation_size('tasks'),
      'indexBytes', pg_indexes_size('tasks')
    ) FROM tasks;`),
  );
}

// Run only against the isolated lab, after loading the fixture at Flyway V16.
export async function upgradeDashboard({ stack, start, stop }) {
  await stop('api');
  const before = snapshot(stack);
  const started = performance.now();
  await start('api');
  const startupMs = Math.round(performance.now() - started);
  const after = snapshot(stack);
  for (const name of ['rows', 'versions', 'activity', 'members'])
    assert.equal(after[name], before[name], 'Cambió ' + name + ' durante la migración');
  const migrationMs = Number(
    stack.sql(`
    SELECT execution_time FROM flyway_schema_history WHERE version='17' AND success;`),
  );
  assert.ok(migrationMs > 0);
  const liveMs = stack.sql(`
    SELECT execution_time FROM flyway_schema_history WHERE version='18' AND success;`);
  assert.match(liveMs, /^\d+$/);
  const tagsMs = stack.sql(`
    SELECT execution_time FROM flyway_schema_history WHERE version='19' AND success;`);
  assert.match(tagsMs, /^\d+$/);
  assert.equal(stack.sql("SELECT to_regclass('public.tasks_project_with_tags') IS NOT NULL;"), 't');
  assert.equal(
    stack.sql(`
    SELECT count(*) FROM tasks WHERE search_document IS DISTINCT FROM
      lower(concat_ws(' ', title, description, category, array_to_string(tags, ' ')));`),
    '0',
  );
  // Match the visibility map of the clean-install benchmark, outside Flyway's transaction.
  stack.sql('VACUUM (ANALYZE) tasks;');
  console.log(
    'V17, V18, V19 y arranque completo en milisegundos',
    migrationMs,
    Number(liveMs),
    Number(tagsMs),
    startupMs,
  );
  return { before, after, migrationMs, liveMs: Number(liveMs), tagsMs: Number(tagsMs), startupMs };
}
