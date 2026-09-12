// storage.js
// Persists the cascade library to the browser's real localStorage.
//
// This replaces an earlier version that called window.storage.get/set —
// that's a real API, but only inside Claude.ai's own Artifacts sandbox.
// This app runs as a standalone create-react-app in a normal browser,
// where window.storage doesn't exist. Every save was silently failing.

const LIBRARY_KEY = "cascade-library-v1";

function hasLocalStorage() {
  return typeof window !== "undefined" && !!window.localStorage;
}

function safeParseArray(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      console.warn("cascade-library: stored value wasn't an array — resetting to empty.");
      return [];
    }
    return parsed;
  } catch (err) {
    console.warn("cascade-library: stored value was malformed JSON — resetting to empty.", err);
    return [];
  }
}

/** Reads the whole library. Never throws — missing or corrupted data
 * becomes an empty array, not a crash. */
export function loadLibrary() {
  if (!hasLocalStorage()) return [];
  return safeParseArray(window.localStorage.getItem(LIBRARY_KEY));
}

/** Overwrites the whole library. Returns true only if the write actually
 * succeeded — callers should never assume success without checking this. */
export function saveLibrary(items) {
  if (!hasLocalStorage()) {
    console.error("cascade-library: localStorage is not available in this environment.");
    return false;
  }
  try {
    window.localStorage.setItem(LIBRARY_KEY, JSON.stringify(items));
    return true;
  } catch (err) {
    // Most commonly a quota error — the browser's storage is full.
    console.error("cascade-library: save failed.", err);
    return false;
  }
}

/** Adds one cascade to the front of the library. Returns the new full
 * list on success, or null if the save failed (nothing was written). */
export function addToLibrary(cascade) {
  const next = [cascade, ...loadLibrary()];
  return saveLibrary(next) ? next : null;
}

/** Replaces one cascade in place, matched by id, preserving library order.
 * Returns the new full list on success, or null if the save failed. */
export function updateInLibrary(cascade) {
  const next = loadLibrary().map((c) => (c.id === cascade.id ? cascade : c));
  return saveLibrary(next) ? next : null;
}

/** Removes one cascade by id. Returns the new full list on success, or
 * null if the save failed. */
export function deleteFromLibrary(id) {
  const next = loadLibrary().filter((c) => c.id !== id);
  return saveLibrary(next) ? next : null;
}

/** Empties the library entirely. Returns true only on success. */
export function clearLibrary() {
  return saveLibrary([]);
}
