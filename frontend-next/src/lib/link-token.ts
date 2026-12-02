/**
 * The token from an emailed link (…/reset-password#TOKEN). Anything after "#" is
 * never sent to a server; it is also removed from the address bar and history
 * right away, so it can't be copied, synced or left behind.
 */
export function takeLinkToken() {
  const token = window.location.hash.slice(1);
  if (token) window.history.replaceState(null, "", window.location.pathname);
  return token;
}

/** Opening another link in the same tab only changes the part after "#", which reloads nothing by itself. */
export function onAnotherLink() {
  const reload = () => { if (window.location.hash) window.location.reload(); };
  window.addEventListener("hashchange", reload);
  return () => window.removeEventListener("hashchange", reload);
}
