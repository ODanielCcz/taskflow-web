import type { Session } from './session';

export type LiveEvent = 'tasks' | 'projects' | 'access' | 'sync';

/** The token goes in the first frame, never the request URL or protocol headers. */
export function openChannel(
  session: Session,
  owner: string,
  notify: (event: LiveEvent) => void,
  delayed: (value: boolean) => void,
) {
  const url = new URL('/api/live', location.origin);
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let active = true;
  let online = navigator.onLine;
  let pageOpen = true;
  let failures = 0;
  let channel: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;

  const current = () => active && online && pageOpen && owner === session.owner;
  const refreshVisible = () => {
    if (current() && document.visibilityState === 'visible') notify('sync');
  };
  let warning: ReturnType<typeof setTimeout> | undefined;
  let fallback: ReturnType<typeof setInterval> | undefined;
  // A proxy may allow HTTP but block the upgrade. Keep the open view useful during retries.
  function recovering() {
    if (!current() || fallback !== undefined) return;
    warning = setTimeout(() => {
      if (current()) delayed(true);
    }, 5000);
    fallback = setInterval(refreshVisible, 30000);
  }
  function clearRecovery() {
    clearTimeout(warning);
    clearInterval(fallback);
    fallback = undefined;
    delayed(false);
  }

  function stop() {
    clearTimeout(watchdog);
    clearTimeout(retry);
    retry = undefined;
    const obsolete = channel;
    channel = undefined;
    obsolete?.close();
  }
  function reconnect() {
    if (!current() || retry || channel) return;
    recovering();
    const delay = Math.min(30000, 500 * 2 ** Math.min(failures++, 6));
    retry = setTimeout(connect, delay * (0.8 + Math.random() * 0.4));
  }
  function expectMessage(timeout: number) {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      stop();
      reconnect();
    }, timeout);
  }
  function connect() {
    clearTimeout(retry);
    retry = undefined;
    if (!current() || channel || !session.token) return;
    recovering();
    const token = session.token;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url.href);
    } catch {
      reconnect();
      return;
    }
    channel = socket;
    let ready = false;
    const valid = () => current() && channel === socket;
    expectMessage(12000);
    socket.addEventListener('open', () => {
      if (valid()) socket.send(token);
    });
    socket.addEventListener('message', ({ data }) => {
      if (!valid()) return;
      if (!ready) {
        if (data !== 'ready') return;
        ready = true;
        failures = 0;
        clearRecovery();
        // Covers both the initial read/subscribe race and missed messages on reconnect.
        notify('sync');
      } else if (data === 'tasks' || data === 'projects' || data === 'access' || data === 'sync') {
        notify(data);
      } else if (data !== 'pulse') return;
      expectMessage(60000);
    });
    socket.addEventListener('close', ({ code }) => {
      if (!valid()) return;
      clearTimeout(watchdog);
      channel = undefined;
      recovering();
      if (code === 4401) {
        void session.renew(token, owner).then(reconnect, reconnect);
      } else {
        reconnect();
      }
    });
  }

  const pause = () => {
    pageOpen = false;
    clearRecovery();
    stop();
  };
  const resume = () => {
    pageOpen = true;
    connect();
  };
  const offline = () => {
    online = false;
    clearRecovery();
    stop();
  };
  const restored = () => {
    online = true;
    connect();
  };
  document.addEventListener('visibilitychange', refreshVisible);
  window.addEventListener('offline', offline);
  window.addEventListener('online', restored);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  connect();
  return () => {
    active = false;
    clearRecovery();
    stop();
    document.removeEventListener('visibilitychange', refreshVisible);
    window.removeEventListener('offline', offline);
    window.removeEventListener('online', restored);
    window.removeEventListener('pagehide', pause);
    window.removeEventListener('pageshow', resume);
  };
}
