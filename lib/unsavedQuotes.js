// Work on a quote that hasn't been saved yet is kept in this browser as you go, so clicking out of it, closing the tab or a phone
// reloading the page doesn't lose it. Nothing here touches the saved quote: that only changes when Save is pressed.
const KEY = "lyons:unsaved-quotes";
const KEEP_DAYS = 30;

const browserStore = () => (typeof window === "undefined" ? null : window.localStorage);
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));
// (the hub's own working fields aren't part of the quote)
const own = (quote) => {
  const { _draft, _autoPrefill, _batch, _unsavedKey, ...rest } = quote || {};
  return rest;
};
// The same quote gives the same text whatever order its fields come back in.
export const fingerprint = (quote) => stable(own(quote));

const readAll = (store) => {
  try {
    return JSON.parse(store.getItem(KEY) || "{}") || {};
  } catch {
    return {};
  }
};
const writeAll = (store, all) => {
  try {
    store.setItem(KEY, JSON.stringify(all));
  } catch { /* storage full or blocked: nothing is kept */ }
};

export function readUnsaved(key, store = browserStore()) {
  return (store && readAll(store)[key]) || null;
}

export function writeUnsaved(key, { form, baseline, savedPrint }, store = browserStore(), now = Date.now()) {
  if (!store) return;
  const all = readAll(store);
  for (const [k, v] of Object.entries(all)) if (now - (v.at || 0) > KEEP_DAYS * 86400000) delete all[k];
  all[key] = { form: own(form), baseline, savedPrint, at: now };
  writeAll(store, all);
}

export function clearUnsaved(key, store = browserStore()) {
  if (!store) return;
  const all = readAll(store);
  if (!all[key]) return;
  delete all[key];
  writeAll(store, all);
}

// newest first: [{ key, form, at }]
export function listUnsaved(store = browserStore()) {
  if (!store) return [];
  return Object.entries(readAll(store)).map(([key, v]) => ({ key, ...v })).sort((a, b) => b.at - a.at);
}
