import { join } from 'node:path';

const originals = {
  api: 'taskflow:local',
  notifications: 'taskflow-notifications:local',
  web: 'taskflow-web:local',
};

export function rehearsalOptions(args) {
  const flags = new Set(args);
  if (
    flags.size !== args.length ||
    args.some((flag) => !['--verified-images', '--browser'].includes(flag))
  ) {
    throw new Error('Usa release.mjs [--verified-images] [--browser].');
  }
  return { verified: flags.has('--verified-images'), browser: flags.has('--browser') };
}

// Pin the local IDs observed at the start. A changed tag must never be removed as ours.
export function imageSet({ root, project, verified, docker }) {
  if (!/^taskflow-release-[a-f0-9-]{36}$/.test(project))
    throw new Error('Proyecto de ensayo inválido.');
  const ids = new Map();
  const owned = [];
  const id = (ref) => {
    const value = docker(['image', 'inspect', '--format', '{{.Id}}', ref]);
    if (!/^sha256:[a-f0-9]{64}$/.test(value)) throw new Error('Falta una imagen local.');
    return value;
  };
  function buildTag(suffix, context, input, flags = []) {
    const tag = project + ':' + suffix;
    docker(
      ['build', '--pull=false', '--network', 'none', '-q', '-t', tag, ...flags, context],
      input,
    );
    // Match containers by local image ID. Some builders report a manifest digest on stdout.
    owned.unshift(tag);
    ids.set(tag, id(tag));
    return tag;
  }
  function build() {
    const a = { ...originals };
    if (verified) {
      for (const ref of Object.values(a)) ids.set(ref, id(ref));
    } else {
      for (const service of ['api', 'notifications']) {
        a[service] = buildTag(service + '-a', join(root, 'backend', 'taskflow-' + service));
      }
      const web = join(root, 'frontend/taskflow-web');
      a.web = buildTag('web-a', web, undefined, ['-f', join(web, 'Dockerfile.release')]);
    }
    const b = {};
    for (const [service, ref] of Object.entries(a)) {
      let recipe = 'FROM ' + ref + '\nLABEL taskflow.lab="B"\n';
      if (service === 'web') {
        recipe += `RUN cd /usr/share/nginx/html && sed -i 's|</head>|<meta name="taskflow-lab-version" content="B"></head>|' index.html && grep -q taskflow-lab-version index.html\n`;
      }
      b[service] = buildTag(service + '-b', '-', recipe);
      if (ids.get(ref) === ids.get(b[service])) throw new Error('B debe diferir de A.');
    }
    // The /login health check remains green, but the Angular application cannot start.
    const web = buildTag(
      'web-broken',
      '-',
      'FROM ' +
        b.web +
        '\nRUN cd /usr/share/nginx/html && set -- main-*.js && test "$#" -eq 1 && mv "$1" /tmp/withheld.js\n',
    );
    if (ids.get(web) === ids.get(b.web)) throw new Error('Falta la imagen de fallo web.');
    return { a, b, broken: { ...b, web } };
  }
  function check() {
    for (const [ref, expected] of ids) {
      if (id(ref) !== expected) throw new Error('Cambió una imagen durante el ensayo.');
    }
  }
  function cleanup() {
    let failed = false;
    for (const tag of owned) {
      try {
        if (id(tag) !== ids.get(tag)) throw new Error();
        docker(['image', 'rm', tag]);
      } catch {
        failed = true;
      }
    }
    if (failed) throw new Error('No se pudo confirmar la retirada de las imágenes temporales.');
  }
  return { build, check, cleanup };
}
