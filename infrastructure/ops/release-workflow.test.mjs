import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const workflow = (name) =>
  readFileSync(
    new URL('../../.github/workflows/' + name + '.yml', import.meta.url),
    'utf8',
  ).replaceAll('\r\n', '\n');
const main = workflow('taskflow');
const web = workflow('web');
const tags = 'taskflow:local taskflow-notifications:local taskflow-web:local';
const branch = "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";
const publishWhen =
  "github.event_name == 'workflow_dispatch' && inputs.deploy && inputs.recovery == 'none' && " +
  branch;

// Scope assertions to the job or step that actually consumes an artifact or a credential.
function job(name) {
  const part = main.split('\n  ' + name + ':\n');
  assert.equal(part.length, 2, 'Se esperaba un trabajo ' + name);
  return part[1].split(/\n  [\w-]+:\n/)[0];
}

function step(text, token) {
  const matches = text.split(/^      - /m).filter((line) => line.includes(token));
  assert.equal(matches.length, 1, 'Se esperaba un único paso para ' + token);
  return matches[0];
}

function condition(section) {
  return section.match(/^ +if: (.+)$/m)?.[1];
}

function ordered(text, ...entries) {
  let offset = 0;
  for (const entry of entries) {
    const index = text.indexOf(entry, offset);
    assert.ok(index !== -1, 'Falta o está fuera de orden ' + entry);
    offset = index + entry.length;
  }
}

test('las acciones oficiales usan versiones de Node 24 fijadas por commit y checkout sin credenciales persistentes', () => {
  const minimum = {
    checkout: 7,
    'setup-node': 7,
    'setup-java': 6,
    'upload-artifact': 7,
    'download-artifact': 8,
  };
  const found = new Set();
  for (const text of [web, main]) {
    for (const action of text.matchAll(/^      (?:- |  )uses: actions\/(.+)$/gm)) {
      const match = /^([\w-]+)@[a-f0-9]{40} # v(\d+)\.\d+\.\d+$/.exec(action[1]);
      assert.ok(match && Number(match[2]) >= minimum[match[1]], action[1]);
      found.add(match[1]);
      if (match[1] === 'checkout') {
        const options = text.slice(action.index).split(/\n      - /)[0];
        assert.match(options, /persist-credentials: false/);
      }
    }
  }
  assert.deepEqual(found, new Set(Object.keys(minimum)));
});

test('la imagen Angular se construye una vez desde la compilación probada y pasa por Nginx', () => {
  ordered(
    web,
    'npm ci',
    'npm run check',
    'docker build -f Dockerfile.release -t taskflow-web:local .',
    'docker run --name web',
    'taskflow-web:local',
    "docker container inspect --format '{{.Image}}' web",
    '/hoy',
    'Content-Security-Policy:',
    "script-src 'self';",
    'Cache-Control: no-cache',
    'sw.js',
    'manifest.webmanifest',
    'cmp',
    'docker image save',
    'taskflow-web:local',
    'actions/upload-artifact@',
    'name: verified-web',
  );
  assert.equal(web.match(/docker build/g)?.length, 1);
  assert.doesNotMatch(main, /docker build.*(?:frontend|taskflow-web)|docker pull taskflow-web/);
  const artifact = step(web, 'name: verified-web');
  ordered(artifact, '/web.tar', '/web.id', 'retention-days: 1', 'if-no-files-found: error');
  assert.doesNotMatch(web, /packages: write|secrets\.|docker (?:push|login)/);
  assert.match(job('web'), /uses: \.\/\.github\/workflows\/web.yml/);
});

test('Nginx compara cada JS y CSS con dist y falla si faltan main, los chunks o los estilos', () => {
  const smoke = step(web, 'docker run --name web');
  ordered(
    smoke,
    'set -euo pipefail',
    'browser=dist/taskflow-web/browser',
    'cd "$browser"',
    'shopt -s failglob globstar',
    'main-*.js',
    'chunk-*.js',
    'styles-*.css',
    'sw.js offline.js drafts.js',
    'test -s "$required"',
    'for asset in **/*.js **/*.css',
    'test -s "$asset"',
    '"$url/$asset" | cmp - "$asset"',
  );
});

test('la prueba conjunta comprueba las tres identidades, Angular y la PWA por HTTPS y limpia la misma pila', () => {
  const verify = job('verify');
  ordered(
    verify,
    'needs: web',
    'actions/download-artifact@',
    'name: verified-web',
    'docker image load',
    'taskflow-web:local',
    'web.id',
    'id: stack',
    tags,
    'for service in api notifications web',
    "docker container inspect --format '{{.Image}}'",
    'cmp',
    '/login',
    'X-Frame-Options: DENY',
    'Referrer-Policy: no-referrer',
    'X-Content-Type-Options: nosniff',
    'sw.js',
    'manifest.webmanifest',
    'cmp',
    'Test-LocalStack.ps1 -CheckTrace -CheckSlo',
  );
  const stack = step(verify, 'id: stack');
  ordered(
    stack,
    'pull --policy missing --ignore-buildable',
    'up -d --no-build --pull never --wait',
  );
  assert.doesNotMatch(verify, /packages: write|secrets\.|docker (?:push|login)/);
  assert.match(stack, /--cacert \.local\/tls\/cert\.pem/);
  assert.doesNotMatch(stack, /--insecure|--build\b|curl -k/);
  const composition =
    '--env-file .local/stack.env --env-file .local/smtp.env ' +
    '-f compose.stack.yaml -f compose.web.yaml -f compose.smtp.yaml --profile local';
  assert.ok(stack.includes(composition));
  const cleanup = step(verify, 'down --volumes');
  ordered(
    cleanup,
    "always() && steps.stack.outcome != 'skipped'",
    '-p taskflow-ci',
    composition,
    'down --volumes',
  );
});

test('el ensayo y la publicación conservan los IDs probados y los tres digest de GHCR', () => {
  const verify = job('verify');
  ordered(
    verify,
    'Test-LocalStack.ps1',
    'npm run setup',
    'node infrastructure/ops/lab/release.mjs --verified-images --browser',
    'docker image save -o images.tar ' + tags,
    'name: verified-images',
    'images.tar',
    'image-ids.txt',
  );
  for (const token of ['docker image save', 'name: verified-images']) {
    assert.equal(condition(step(verify, token)), publishWhen);
  }
  const rehearsal = step(verify, 'lab/release.mjs');
  assert.equal(
    condition(rehearsal),
    branch +
      " && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.deploy && inputs.recovery == 'none'))",
  );
  ordered(rehearsal, 'npm run setup', 'lab/release.mjs --verified-images --browser');
  assert.doesNotMatch(rehearsal, /docker build|npm run build/);
  const save = step(verify, 'docker image save');
  ordered(save, tags, 'cmp - image-ids.txt', 'docker image save -o images.tar ' + tags);
  const publish = job('publish');
  ordered(
    publish,
    'needs: integration',
    'name: verified-images',
    'docker image load --input images.tar',
    tags,
    'cmp',
    'image-ids.txt',
    'docker login ghcr.io',
    '--password-stdin',
    'unset GH_TOKEN',
    'docker push',
    'RepoDigests',
    '@sha256:[0-9a-f]{64}',
  );
  assert.doesNotMatch(publish, /docker (?:build|pull)|actions\/checkout|npm /);
  for (const [image, suffix, output, input] of [
    ['taskflow', '', 'image', 'TASKFLOW_IMAGE'],
    [
      'taskflow-notifications',
      '-notifications',
      'notifications_image',
      'TASKFLOW_NOTIFICATIONS_IMAGE',
    ],
    ['taskflow-web', '-web', 'web_image', 'TASKFLOW_WEB_IMAGE'],
  ]) {
    assert.ok(
      publish.includes('publish_image ' + image + ':local "$repo' + suffix + '" ' + output),
    );
    assert.ok(publish.includes(output + ': $' + '{{ steps.push.outputs.' + output + ' }}'));
    assert.ok(job('deploy').includes(input + ': $' + '{{ needs.publish.outputs.' + output + ' }}'));
  }
});

test('solo el despliegue manual en la rama principal puede publicar y la recuperación no toca GHCR', () => {
  assert.match(job('selection'), /inputs.deploy && inputs.recovery != 'none'/);
  for (const name of ['publish', 'deploy']) assert.equal(condition(job(name)), publishWhen);
  assert.equal(main.match(/packages: write/g)?.length, 1);
  assert.match(job('publish'), /packages: write/);
  assert.match(job('deploy'), /needs: publish/);
  for (const name of ['deploy', 'recover']) {
    const release = job(name);
    assert.match(release, /environment: production/);
    assert.match(release, /concurrency: taskflow-production/);
    assert.match(release, /runs-on: \[self-hosted, linux, taskflow-production\]/);
    assert.doesNotMatch(release, /packages: write|always\(\)/);
  }
  const recover = job('recover');
  assert.equal(
    condition(recover),
    "github.event_name == 'workflow_dispatch' && !inputs.deploy && " +
      "(inputs.recovery == 'rollback' || inputs.recovery == 'recover') && " +
      branch,
  );
  assert.ok(recover.includes('deploy.sh "$OPERATION"'));
  assert.doesNotMatch(
    recover,
    /needs:|secrets\.|docker (?:login|push|pull|build)|packages:|verified-images/,
  );
});

test('la integración exige la comprobación de Windows sin dar acceso a publicación', () => {
  const windows = job('windows');
  ordered(
    windows,
    'windows-latest',
    'environment.test.mjs',
    'internal-tls.test.mjs',
    'release-lab.test.mjs',
    'stack-tools.test.mjs',
    'gradlew.bat ktlint',
    'ArchitectureTest',
    'TaskPermissionsTest',
    'checks/layers.test.mjs',
  );
  assert.doesNotMatch(windows, /packages: write|secrets\.|docker (?:push|login)/);
  assert.match(job('integration'), /needs: \[web, verify, windows\]/);
});
