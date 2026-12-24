import { spawnSync } from 'node:child_process';

const task = process.argv[2];
if (!['build', 'check'].includes(task)) throw new Error('Usa build o check.');
const project = process.argv[3];
if (project && !['api', 'notifications'].includes(project))
  throw new Error('Proyecto desconocido.');
const tasks = (task === 'check' ? ['check', 'jacocoTestReport', 'bootJar'] : ['bootJar']).map(
  (name) => (project ? ':taskflow-' + project + ':' + name : name),
);
if (process.env.GRADLE_OFFLINE === '1') tasks.push('--offline');
const windows = process.platform === 'win32';
const gradle = spawnSync(
  windows ? 'cmd.exe' : 'bash',
  [...(windows ? ['/d', '/c', 'gradlew.bat'] : ['gradlew']), ...tasks],
  { cwd: new URL('../../backend/', import.meta.url), stdio: 'inherit' },
);
if (gradle.error) throw gradle.error;
process.exitCode = gradle.status ?? 1;
