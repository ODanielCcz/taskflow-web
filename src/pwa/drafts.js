// Shared by Angular and the static offline page. One key per item avoids lost
// appends from other tabs and preserves its idempotency key across retries.
export const sessionKey = 'tf-login';
export const draftPrefix = 'tf-pending/';

const prefix = (owner) => draftPrefix + owner + '/';
const binding = (owner) => prefix(owner) + 'account';
const keys = () => Object.keys(localStorage).filter((key) => key.startsWith(draftPrefix));

export function boundOwner() {
  const owner = localStorage.getItem(sessionKey);
  return boundAccount(owner) ? owner : null;
}

export function boundAccount(owner) {
  return owner && localStorage.getItem(sessionKey) === owner
    ? localStorage.getItem(binding(owner))
    : null;
}

export function belongsTo(owner, user) {
  return !!user && boundAccount(owner) === user;
}

export function bindDrafts(owner, user) {
  if (!owner || !user || localStorage.getItem(sessionKey) !== owner) return;
  const sameAccount = belongsTo(owner, user);
  for (const key of keys()) {
    if (localStorage.getItem(sessionKey) !== owner) return;
    if (!sameAccount || !key.startsWith(prefix(owner))) localStorage.removeItem(key);
  }
  if (!sameAccount) localStorage.setItem(binding(owner), user);
}

export function clearDrafts(owner) {
  for (const key of keys()) {
    if (key.startsWith(prefix(owner))) localStorage.removeItem(key);
  }
}

export function listDrafts(owner) {
  if (!owner || owner !== boundOwner()) return [];
  return keys()
    .filter((key) => key.startsWith(prefix(owner)) && key !== binding(owner))
    .map((key) => ({ id: key.slice(prefix(owner).length), title: localStorage.getItem(key) }))
    .filter(({ title }) => title);
}

export function enqueue(owner, input) {
  const title = input.trim();
  if (!title || title.length > 150 || title.includes('\0') || !owner || owner !== boundOwner())
    return null;
  const id = crypto.randomUUID();
  localStorage.setItem(prefix(owner) + id, title);
  return id;
}

export function discard(owner, id) {
  if (owner && owner === boundOwner() && id !== 'account')
    localStorage.removeItem(prefix(owner) + id);
}
