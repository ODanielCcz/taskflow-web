import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import {
  apiEnvironment,
  javaExecutable,
  notificationsEnvironment,
  services,
  testSettings,
} from './environment.mjs';

export async function get(port, path) {
  const response = await fetch('http://127.0.0.1:' + port + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  return response.json();
}

// Only the randomly named disposable project exposes operations that inject failures.
export async function isolatedLab(exercise, { beforeMigration = false } = {}) {
  const stack = services('test', await testSettings());
  const controller = new AbortController();
  const { signal } = controller;
  const children = new Map();
  const interrupt = (name) => {
    process.exitCode = name === 'SIGINT' ? 130 : 143;
    controller.abort();
  };

  async function until(description, check, timeout = 45000) {
    const limit = Date.now() + timeout;
    do {
      signal.throwIfAborted();
      for (const [name, { java }] of children) {
        if (java.exitCode !== null || java.signalCode)
          throw new Error(name + ' terminó antes de ' + description);
      }
      if (await check()) return;
      await delay(350, undefined, { signal });
    } while (Date.now() < limit);
    assert.fail('Tiempo agotado al esperar ' + description);
  }

  async function stop(name) {
    const process = children.get(name);
    if (!process) return;
    const { java, exit } = process;
    children.delete(name);
    java.kill();
    const force = setTimeout(() => java.kill('SIGKILL'), 15000);
    try {
      await exit;
    } finally {
      clearTimeout(force);
    }
  }

  function launcher(config) {
    return async (name, options = {}, port = stack.notificationsPort) => {
      signal.throwIfAborted();
      assert.ok(!children.has(name));
      const api = name === 'api';
      const env = api
        ? apiEnvironment(config, stack.apiPort, { isolated: true })
        : notificationsEnvironment(config, stack.apiPort, port, { isolated: true });
      const java = spawn(
        javaExecutable(),
        ['-jar', api ? 'build/libs/taskflow.jar' : 'build/libs/taskflow-notifications.jar'],
        {
          cwd: new URL(
            '../../backend/taskflow-' + (api ? 'api' : 'notifications') + '/',
            import.meta.url,
          ),
          env: {
            ...env,
            TASKFLOW_EVENTS_DELAY: '200',
            TASKFLOW_RECEIPTS_DELAY: '200',
            TASKFLOW_REMINDERS_DELAY: '250',
            LOGGING_LEVEL_ROOT: 'WARN',
            SPRING_MAIN_BANNER_MODE: 'off',
            ...options,
          },
          stdio: 'inherit',
        },
      );
      const exit = once(java, 'exit');
      children.set(name, { java, exit });
      await until(
        'el inicio de ' + name,
        async () =>
          (await get(env.SERVER_PORT, '/actuator/health').catch(() => null))?.status === 'UP',
        120000,
      );
    };
  }

  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  try {
    const config = await stack.up({ beforeMigration });
    signal.throwIfAborted();
    await exercise({ stack, start: launcher(config), stop, until, mailPort: config.MAIL_PORT });
  } catch (error) {
    if (!signal.aborted || error.name !== 'AbortError') throw error;
  } finally {
    try {
      await Promise.allSettled(Array.from(children.keys(), stop));
      stack.down();
    } finally {
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
    }
  }
}
