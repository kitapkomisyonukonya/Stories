/**
 * Preview (reviewer) mode: hidden books and levels are shown in the library as readers will see
 * them, for the teachers who check them. A link with ?gizli=1 turns it on and the browser
 * remembers it, so it stays on after the link's query is gone (home-screen icon, bookmark,
 * reload). ?gizli=0 or the Exit button turns it off. The admin panel's iframe (?gizli=panel)
 * sees hidden books only while it carries the query and never turns the mode on for the browser.
 */
const STORAGE_KEY = 'v2:preview-mode';
const OFF_VALUES = new Set(['0', 'kapat', 'off']);

const readPreviewMode = (): boolean => {
  if (typeof window === 'undefined') return false;
  const value = new URLSearchParams(window.location.search).get('gizli');
  const off = value !== null && OFF_VALUES.has(value.toLowerCase());
  try {
    if (off) {
      window.localStorage.removeItem(STORAGE_KEY);
      return false;
    }
    if (value !== null && value !== 'panel') window.localStorage.setItem(STORAGE_KEY, '1');
    return value !== null || window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return value !== null && !off;
  }
};

/** Fixed for the page's lifetime: the catalog is built once when the app loads. */
export const previewMode: boolean = readPreviewMode();

/** Turns preview mode off and reloads the library without hidden books. */
export const exitPreviewMode = () => {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing stored
  }
  const url = new URL(window.location.href);
  url.searchParams.delete('gizli');
  url.hash = '#/';
  window.history.replaceState(null, '', url.toString());
  window.location.reload();
};
