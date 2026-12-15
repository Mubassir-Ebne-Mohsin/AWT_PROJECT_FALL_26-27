const checks = new Set<() => boolean>();
export function registerDraftGuard(guard: () => boolean) {
  checks.add(guard);
  return () => { checks.delete(guard); };
}
export function confirmDraftNavigation(path: string) {
  if (typeof window === "undefined" || ![...checks].some(check => check())) return true;
  const current = location.pathname.match(/^\/designs\/([^/]+)/)?.[1];
  const next = new URL(path, location.href);
  if (next.origin === location.origin && next.pathname === location.pathname && next.search === location.search) return true;
  if (current && next.origin === location.origin && next.pathname.startsWith("/designs/" + current + "/")) return true;
  return window.confirm("Leave with unsaved changes or an unconfirmed calculation? Memory-only recovery cannot survive a page reload.");
}

/** Same-origin Blob downloads save a file without navigating away or abandoning the draft. */
export function isLocalFileDownload(href: string, hasDownload: boolean, origin: string) {
  if (!hasDownload) return false;
  try { const url = new URL(href); return url.protocol === "blob:" && url.origin === origin; }
  catch { return false; }
}
