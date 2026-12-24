import { belongsTo, boundAccount, boundOwner, discard, enqueue, listDrafts } from '/drafts.js';

const status = document.querySelector('#status');
const title = document.querySelector('#title');
const main = document.querySelector('main');
const queue = document.querySelector('ul');
const owner = boundOwner();
const account = boundAccount(owner);
let timer;
let checking = false;
let retryDelay = 1000;

function render() {
  queue.replaceChildren();
  if (!belongsTo(owner, account)) {
    main.hidden = true;
    title.value = '';
    status.textContent = 'Se necesita conexión para volver a identificar tu cuenta.';
    return;
  }
  main.hidden = false;
  status.textContent =
    'Al recuperar la conexión, tus borradores se crearán como tareas personales sin fecha.';
  const drafts = listDrafts(owner);
  for (const item of drafts) {
    const row = document.createElement('li');
    const text = document.createElement('span');
    text.textContent = item.title;
    const button = document.createElement('button');
    button.textContent = 'Descartar';
    button.setAttribute('aria-label', 'Descartar ' + item.title);
    button.addEventListener('click', () => {
      if (!belongsTo(owner, account)) return render();
      discard(owner, item.id);
      render();
    });
    row.append(text, button);
    queue.append(row);
  }
  if (!drafts.length) {
    const empty = document.createElement('li');
    empty.textContent = 'No hay borradores.';
    queue.append(empty);
  }
}

document.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (!belongsTo(owner, account)) return render();
  try {
    if (!enqueue(owner, title.value)) {
      status.textContent = 'Escribe un título de entre 1 y 150 caracteres.';
      return;
    }
  } catch {
    status.textContent = 'No se pudo guardar el borrador en este navegador.';
    return;
  }
  title.value = '';
  title.focus();
  render();
  void reconnect();
});

// A failed navigation can load this page while the browser is already online.
// Wait for the app itself and never interrupt someone typing a new title.
async function reconnect() {
  clearTimeout(timer);
  if (checking || document.visibilityState !== 'visible' || !navigator.onLine) return;
  checking = true;
  try {
    const response = await fetch('/inicio', {
      method: 'HEAD',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok && navigator.onLine) {
      if (title.value.trim() && !main.hidden) {
        status.textContent = 'Ya hay conexión. Guarda el borrador para volver a TaskFlow.';
      } else {
        location.replace('/inicio');
      }
      return;
    }
  } catch {
    // The network may return before the server or service worker can navigate.
  } finally {
    checking = false;
  }
  timer = setTimeout(reconnect, retryDelay);
  retryDelay = Math.min(30000, retryDelay * 2);
}

window.addEventListener('storage', render);
window.addEventListener('pageshow', () => {
  render();
  void reconnect();
});
document.addEventListener('visibilitychange', reconnect);
window.addEventListener('offline', () => {
  clearTimeout(timer);
  retryDelay = 1000;
  render();
});
window.addEventListener('online', reconnect);
render();
