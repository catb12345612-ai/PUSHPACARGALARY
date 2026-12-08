// Pushpa Car Gallery - Firebase v13.4.0 Realtime Database & Offline-First Sync Queue
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js";
import {
  getDatabase,
  ref,
  onValue,
  set,
  push,
  update,
  remove,
  runTransaction
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";
import { safeStorage } from "./utils.js";

const firebaseConfig = {
  apiKey: "AIzaSyDbaJtPbbT_D9TvlOWNYbtL5TfZWSOCMvg",
  authDomain: "pushpacargalary.firebaseapp.com",
  databaseURL: "https://pushpacargalary-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "pushpacargalary",
  storageBucket: "pushpacargalary.firebasestorage.app",
  messagingSenderId: "307509697690",
  appId: "1:307509697690:web:7a1f7679e3bdf6dc4f5323",
  measurementId: "G-5SYNQ62CFX"
};

export const app = initializeApp(firebaseConfig);

let analytics = null;
try {
  analytics = getAnalytics(app);
} catch {
  // Analytics may be blocked in strict privacy environments or non-http origins
}
export { analytics };

export const db = getDatabase(app);

const CACHE_KEY = 'pcg_rtdb_cache_v1';
const QUEUE_KEY = 'pcg_rtdb_queue_v1';

let onlineState = typeof navigator !== 'undefined' ? navigator.onLine : true;
const connectionListeners = new Set();

function notifyConnectionListeners() {
  const queueLen = getPendingQueueCount();
  for (const cb of connectionListeners) {
    try {
      cb({ online: onlineState, pendingWrites: queueLen });
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function getPendingQueueCount() {
  const queue = safeStorage.get(QUEUE_KEY, []);
  return Array.isArray(queue) ? queue.length : 0;
}

export function subscribeConnectionStatus(cb) {
  connectionListeners.add(cb);
  cb({ online: onlineState, pendingWrites: getPendingQueueCount() });
  return () => connectionListeners.delete(cb);
}

/** Read cached collection/object synchronously from localStorage. */
export function getCachedNode(path, fallback = {}) {
  const cache = safeStorage.get(CACHE_KEY, {});
  if (cache && Object.prototype.hasOwnProperty.call(cache, path)) {
    return cache[path] ?? fallback;
  }
  return fallback;
}

/** Update local cache synchronously for instant UI updates & offline continuity. */
export function setCachedNode(path, value) {
  const cache = safeStorage.get(CACHE_KEY, {});
  const next = cache && typeof cache === 'object' ? cache : {};
  next[path] = value;
  safeStorage.set(CACHE_KEY, next);
}

function setNestedCachedValue(rootPath, subPath, value) {
  const current = getCachedNode(rootPath, {});
  const clone = current && typeof current === 'object' ? { ...current } : {};
  if (!subPath) {
    setCachedNode(rootPath, value);
    return;
  }
  const parts = subPath.split('/').filter(Boolean);
  let cursor = clone;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (!cursor[p] || typeof cursor[p] !== 'object') cursor[p] = {};
    else cursor[p] = { ...cursor[p] };
    cursor = cursor[p];
  }
  const last = parts[parts.length - 1];
  if (value === null) {
    delete cursor[last];
  } else {
    cursor[last] = value;
  }
  setCachedNode(rootPath, clone);
}

function enqueueWrite(op) {
  const queue = safeStorage.get(QUEUE_KEY, []);
  const next = Array.isArray(queue) ? queue : [];
  next.push({ ...op, queuedAt: Date.now() });
  safeStorage.set(QUEUE_KEY, next.slice(-200));
  notifyConnectionListeners();
}

export async function flushOfflineQueue() {
  const queue = safeStorage.get(QUEUE_KEY, []);
  if (!Array.isArray(queue) || queue.length === 0) return { flushed: 0, remaining: 0 };

  const remaining = [];
  let flushed = 0;

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      if (item.kind === 'set') {
        await set(ref(db, item.path), item.data);
      } else if (item.kind === 'update') {
        await update(ref(db, item.path), item.data);
      } else if (item.kind === 'remove') {
        await remove(ref(db, item.path));
      }
      flushed++;
    } catch {
      remaining.push(...queue.slice(i));
      break;
    }
  }

  safeStorage.set(QUEUE_KEY, remaining);
  notifyConnectionListeners();
  return { flushed, remaining: remaining.length };
}

// Monitor Firebase Realtime Database connection status
try {
  const connectedRef = ref(db, '.info/connected');
  onValue(connectedRef, (snap) => {
    onlineState = Boolean(snap.val());
    notifyConnectionListeners();
    if (onlineState) {
      flushOfflineQueue();
    }
  });
} catch {
  // Handled via browser online/offline fallback
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    onlineState = true;
    notifyConnectionListeners();
    flushOfflineQueue();
  });
  window.addEventListener('offline', () => {
    onlineState = false;
    notifyConnectionListeners();
  });
}

/**
 * Subscribe to a top-level RTDB node with instant localStorage hydration
 * followed by live Firebase updates.
 */
export function subscribeNode(nodePath, onData, fallback = {}) {
  const cached = getCachedNode(nodePath, fallback);
  onData(cached, { fromCache: true });

  const nodeRef = ref(db, nodePath);
  return onValue(
    nodeRef,
    (snapshot) => {
      const val = snapshot.exists() ? snapshot.val() : fallback;
      setCachedNode(nodePath, val);
      onData(val, { fromCache: false });
    },
    () => {
      // Keep cached data active if offline or rule-restricted
      onData(getCachedNode(nodePath, fallback), { fromCache: true });
    }
  );
}

/**
 * Synchronous-start write helper: updates local cache immediately so UI and window.print()
 * never wait for network, while executing Firebase write (or queueing if offline).
 */
export function syncSet(fullPath, data) {
  const parts = fullPath.split('/').filter(Boolean);
  if (parts.length === 1) {
    setCachedNode(parts[0], data);
  } else if (parts.length > 1) {
    setNestedCachedValue(parts[0], parts.slice(1).join('/'), data);
  }

  const promise = set(ref(db, fullPath), data).catch(() => {
    enqueueWrite({ kind: 'set', path: fullPath, data });
    return { queued: true };
  });
  return promise;
}

export function syncUpdate(fullPath, patchData) {
  const parts = fullPath.split('/').filter(Boolean);
  if (parts.length === 1) {
    const existing = getCachedNode(parts[0], {});
    setCachedNode(parts[0], { ...existing, ...patchData });
  } else if (parts.length > 1) {
    const root = parts[0];
    const sub = parts.slice(1).join('/');
    const currentRoot = getCachedNode(root, {});
    let target = currentRoot;
    for (const seg of parts.slice(1)) {
      target = target && typeof target === 'object' ? target[seg] : null;
    }
    setNestedCachedValue(root, sub, { ...(target || {}), ...patchData });
  }

  const promise = update(ref(db, fullPath), patchData).catch(() => {
    enqueueWrite({ kind: 'update', path: fullPath, data: patchData });
    return { queued: true };
  });
  return promise;
}

export function syncPushWithId(rootPath, itemData) {
  const newRef = push(ref(db, rootPath));
  const id = newRef.key || `id_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const payload = { ...itemData, id };
  setNestedCachedValue(rootPath, id, payload);

  const promise = set(newRef, payload).catch(() => {
    enqueueWrite({ kind: 'set', path: `${rootPath}/${id}`, data: payload });
    return { queued: true, id };
  });
  return { id, payload, promise };
}

export function syncRemove(fullPath) {
  const parts = fullPath.split('/').filter(Boolean);
  if (parts.length === 1) {
    setCachedNode(parts[0], {});
  } else if (parts.length > 1) {
    setNestedCachedValue(parts[0], parts.slice(1).join('/'), null);
  }

  const promise = remove(ref(db, fullPath)).catch(() => {
    enqueueWrite({ kind: 'remove', path: fullPath, data: null });
    return { queued: true };
  });
  return promise;
}

export async function syncRunTransaction(fullPath, updaterFn) {
  try {
    return await runTransaction(ref(db, fullPath), updaterFn);
  } catch {
    return null;
  }
}

export { ref, onValue, set, push, update, remove, runTransaction };
