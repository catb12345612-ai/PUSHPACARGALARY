// Pushpa Car Gallery - Dual-Layer Sync Engine (Node Backend API + BroadcastChannel + Firebase RTDB + Offline Cache)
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
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInAnonymously,
  signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { safeStorage, generateCode } from "./utils.js?v=20261215h";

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
let auth = null;
try {
  auth = getAuth(app);
} catch {
  auth = null;
}

const CACHE_KEY = 'pcg_rtdb_cache_v1';
const QUEUE_KEY = 'pcg_rtdb_queue_v1';

let onlineState = typeof navigator !== 'undefined' ? navigator.onLine : true;
let backendAvailable = false;
let backendChecked = false;
let firebaseWriteBlocked = false;
let cloudWriteVerified = false;
let isFlushingQueue = false;
let currentAuthUser = null;

const connectionListeners = new Set();
const writeBlockedListeners = new Set();
const nodeSubscribers = new Map(); // nodePath -> Set<cb>
const locallyDirtyNodes = new Set();

function notifyWriteBlocked(path, err) {
  const msg = String(err?.message || err?.code || 'PERMISSION_DENIED');
  for (const cb of writeBlockedListeners) {
    try {
      cb({ path, message: msg, isPermission: /permission_denied/i.test(msg) });
    } catch {
      // Ignore listener error
    }
  }
}

export function subscribeWriteBlocked(cb) {
  writeBlockedListeners.add(cb);
  return () => writeBlockedListeners.delete(cb);
}

const broadcast =
  typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('pcg_realtime_sync_v1') : null;

function validateFirebasePath(fullPath) {
  if (typeof fullPath !== 'string') return '';
  const cleaned = fullPath
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'undefined' && s !== 'null' && !/[.#$\[\]]/.test(s));
  return cleaned.join('/');
}

function sanitizeFirebaseData(val) {
  if (val === undefined) return null;
  if (val === null) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean' || typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val.filter((item) => item !== undefined).map((item) => sanitizeFirebaseData(item));
  }
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined || !k || /[.#$\[\]\/]/.test(k)) continue;
      out[k] = sanitizeFirebaseData(v);
    }
    return out;
  }
  return String(val);
}

function isOfflineNow() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  return !onlineState;
}

export function isBackendAvailable() {
  return backendAvailable;
}

export function isFirebaseBlocked() {
  return firebaseWriteBlocked;
}

function getConnectionSnapshot() {
  return {
    online: onlineState,
    syncing: isFlushingQueue,
    backend: backendAvailable,
    firebaseBlocked: firebaseWriteBlocked,
    cloudWriteVerified,
    authEmail: currentAuthUser?.email || '',
    authUid: currentAuthUser?.uid || '',
    pendingWrites: getPendingQueueCount()
  };
}

function notifyConnectionListeners() {
  const snap = getConnectionSnapshot();
  for (const cb of connectionListeners) {
    try {
      cb(snap);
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
  cb(getConnectionSnapshot());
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

/** Update local cache synchronously for instant UI updates & cross-tab continuity. */
export function setCachedNode(path, value) {
  const cache = safeStorage.get(CACHE_KEY, {});
  const next = cache && typeof cache === 'object' ? cache : {};
  next[path] = value;
  safeStorage.set(CACHE_KEY, next);
}

function notifyLocalNodeSubscribers(nodePath, data, meta = { fromCache: false }) {
  const cbs = nodeSubscribers.get(nodePath);
  if (!cbs) return;
  for (const cb of cbs) {
    try {
      cb(data, meta);
    } catch {
      // Ignore subscriber error
    }
  }
}

function setNestedCachedValue(rootPath, subPath, value) {
  const current = getCachedNode(rootPath, {});
  const clone = current && typeof current === 'object' ? { ...current } : {};
  if (!subPath) {
    setCachedNode(rootPath, value);
    return clone;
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
  return clone;
}

function enqueueWrite(op) {
  const queue = safeStorage.get(QUEUE_KEY, []);
  const next = Array.isArray(queue) ? queue : [];
  next.push({ ...op, queuedAt: Date.now() });
  safeStorage.set(QUEUE_KEY, next.slice(-200));
  notifyConnectionListeners();
}

async function sendToBackendApi(method, fullPath, data) {
  try {
    const url = `/api/node/${fullPath.split('/').filter(Boolean).map(encodeURIComponent).join('/')}`;
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'DELETE' ? undefined : JSON.stringify({ data })
    });
    if (res.ok) {
      backendAvailable = true;
      return await res.json();
    }
  } catch {
    // Node backend may not be running (static mode)
  }
  return null;
}

export async function flushOfflineQueue() {
  if (isFlushingQueue || isOfflineNow()) return { flushed: 0, remaining: getPendingQueueCount() };
  const queue = safeStorage.get(QUEUE_KEY, []);
  if (!Array.isArray(queue) || queue.length === 0) return { flushed: 0, remaining: 0 };

  isFlushingQueue = true;
  notifyConnectionListeners();

  const remaining = [];
  let flushed = 0;

  try {
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      const safePath = validateFirebasePath(item?.path);
      if (!safePath) continue;
      const cleanData = sanitizeFirebaseData(item.data);
      try {
        if (item.kind === 'set') {
          await set(ref(db, safePath), cleanData);
        } else if (item.kind === 'update') {
          await update(ref(db, safePath), cleanData);
        } else if (item.kind === 'remove') {
          await remove(ref(db, safePath));
        }
        flushed++;
      } catch (err) {
        const msg = String(err?.message || err?.code || '');
        if (/permission_denied/i.test(msg)) {
          firebaseWriteBlocked = true;
          if (backendAvailable) continue;
        }
        remaining.push(...queue.slice(i));
        break;
      }
    }
    safeStorage.set(QUEUE_KEY, remaining);
  } finally {
    isFlushingQueue = false;
    notifyConnectionListeners();
  }
  return { flushed, remaining: remaining.length };
}

// BroadcastChannel + storage event cross-tab instant sync
if (broadcast) {
  broadcast.onmessage = (event) => {
    const { type, node, data } = event.data || {};
    if (type === 'node_update' && node) {
      setCachedNode(node, data);
      notifyLocalNodeSubscribers(node, data, { fromCache: false, source: 'broadcast' });
    }
  };
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === CACHE_KEY && e.newValue) {
      try {
        const parsed = JSON.parse(e.newValue);
        for (const [node, data] of Object.entries(parsed || {})) {
          notifyLocalNodeSubscribers(node, data, { fromCache: false, source: 'storage' });
        }
      } catch {
        // Ignore malformed storage JSON
      }
    }
  });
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

// Probe Node Backend only when running on local dev server (avoids 404 console errors on static hosts)
async function initNodeBackendSync() {
  if (backendChecked) return;
  backendChecked = true;
  if (typeof window === 'undefined') return;
  const host = window.location.hostname;
  const isLocalServer = (host === '127.0.0.1' || host === 'localhost') && window.location.protocol.startsWith('http');
  if (!isLocalServer) return;
  try {
    const health = await fetch('/api/health', { cache: 'no-store' });
    if (!health.ok) return;
    backendAvailable = true;
    notifyConnectionListeners();

    const dbRes = await fetch('/api/db', { cache: 'no-store' });
    if (dbRes.ok) {
      const allData = await dbRes.json();
      for (const [node, val] of Object.entries(allData || {})) {
        if (val !== undefined && val !== null) {
          setCachedNode(node, val);
          notifyLocalNodeSubscribers(node, val, { fromCache: false, source: 'backend' });
        }
      }
    }

    if (typeof EventSource !== 'undefined') {
      const es = new EventSource('/api/events');
      es.addEventListener('node', (ev) => {
        try {
          const { node, data } = JSON.parse(ev.data || '{}');
          if (node) {
            setCachedNode(node, data);
            notifyLocalNodeSubscribers(node, data, { fromCache: false, source: 'sse' });
          }
        } catch {
          // Ignore malformed SSE frame
        }
      });
    }
  } catch {
    backendAvailable = false;
  }
}

initNodeBackendSync();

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

/**
 * Subscribe to a top-level node with instant localStorage hydration,
 * Node backend SSE updates, cross-tab BroadcastChannel, and Firebase RTDB.
 */
export function subscribeNode(nodePath, onData, fallback = {}) {
  if (!nodeSubscribers.has(nodePath)) {
    nodeSubscribers.set(nodePath, new Set());
  }
  nodeSubscribers.get(nodePath).add(onData);

  const cached = getCachedNode(nodePath, fallback);
  onData(cached, { fromCache: true });

  const nodeRef = ref(db, nodePath);
  const unsubFb = onValue(
    nodeRef,
    (snapshot) => {
      // When the local Node backend is active and Firebase writes are locked/stale,
      // or when a node has local edits blocked by Firebase rules, keep the local state instead of reverting.
      if (backendAvailable && firebaseWriteBlocked) return;
      if (firebaseWriteBlocked && locallyDirtyNodes.has(nodePath)) return;
      const val = snapshot.exists() ? snapshot.val() : fallback;
      // Avoid overwriting populated local backend data with empty fallback from Firebase
      if (backendAvailable && (!snapshot.exists() || (typeof val === 'object' && Object.keys(val).length === 0))) {
        return;
      }
      setCachedNode(nodePath, val);
      onData(val, { fromCache: false, source: 'firebase' });
    },
    () => {
      onData(getCachedNode(nodePath, fallback), { fromCache: true });
    }
  );

  return () => {
    nodeSubscribers.get(nodePath)?.delete(onData);
    unsubFb();
  };
}

function broadcastNodeChange(rootNode) {
  const latest = getCachedNode(rootNode, {});
  notifyLocalNodeSubscribers(rootNode, latest, { fromCache: false, source: 'local' });
  if (broadcast) {
    try {
      broadcast.postMessage({ type: 'node_update', node: rootNode, data: latest });
    } catch {
      // Ignore closed channel
    }
  }
}

/**
 * Synchronous-start write helper: updates local cache + cross-tab broadcast immediately,
 * persists to Node backend (/api/node) and Firebase RTDB in background.
 */
export function syncSet(fullPath, data) {
  const cleanPath = validateFirebasePath(fullPath);
  if (!cleanPath) return Promise.resolve([]);
  const cleanData = sanitizeFirebaseData(data);
  const parts = cleanPath.split('/').filter(Boolean);
  const root = parts[0];
  if (parts.length === 1) {
    setCachedNode(root, cleanData);
  } else if (parts.length > 1) {
    setNestedCachedValue(root, parts.slice(1).join('/'), cleanData);
  }
  broadcastNodeChange(root);

  const backendPromise = backendAvailable ? sendToBackendApi('PUT', cleanPath, cleanData) : Promise.resolve(null);
  if (isOfflineNow()) {
    locallyDirtyNodes.add(root);
    enqueueWrite({ kind: 'set', path: cleanPath, data: cleanData });
    return Promise.all([backendPromise, Promise.resolve({ queued: true })]);
  }
  const fbPromise = set(ref(db, cleanPath), cleanData)
    .then(() => {
      locallyDirtyNodes.delete(root);
      firebaseWriteBlocked = false;
      cloudWriteVerified = true;
      notifyConnectionListeners();
      return { ok: true };
    })
    .catch((err) => {
      const msg = String(err?.message || err?.code || '');
      locallyDirtyNodes.add(root);
      if (/permission_denied/i.test(msg)) {
        firebaseWriteBlocked = true;
        notifyConnectionListeners();
        notifyWriteBlocked(cleanPath, err);
        return { ok: false, blocked: true, error: msg };
      }
      enqueueWrite({ kind: 'set', path: cleanPath, data: cleanData });
      return { ok: false, queued: true, error: msg };
    });

  return Promise.all([backendPromise, fbPromise]);
}

export function syncUpdate(fullPath, patchData) {
  const cleanPath = validateFirebasePath(fullPath);
  if (!cleanPath) return Promise.resolve([]);
  const cleanPatch = sanitizeFirebaseData(patchData);
  const parts = cleanPath.split('/').filter(Boolean);
  const root = parts[0];
  if (parts.length === 1) {
    const existing = getCachedNode(root, {});
    setCachedNode(root, { ...existing, ...cleanPatch });
  } else if (parts.length > 1) {
    const sub = parts.slice(1).join('/');
    const currentRoot = getCachedNode(root, {});
    let target = currentRoot;
    for (const seg of parts.slice(1)) {
      target = target && typeof target === 'object' ? target[seg] : null;
    }
    setNestedCachedValue(root, sub, { ...(target || {}), ...cleanPatch });
  }
  broadcastNodeChange(root);

  const backendPromise = backendAvailable ? sendToBackendApi('PATCH', cleanPath, cleanPatch) : Promise.resolve(null);
  if (isOfflineNow()) {
    locallyDirtyNodes.add(root);
    enqueueWrite({ kind: 'update', path: cleanPath, data: cleanPatch });
    return Promise.all([backendPromise, Promise.resolve({ queued: true })]);
  }
  const fbPromise = update(ref(db, cleanPath), cleanPatch)
    .then(() => {
      locallyDirtyNodes.delete(root);
      firebaseWriteBlocked = false;
      cloudWriteVerified = true;
      notifyConnectionListeners();
      return { ok: true };
    })
    .catch((err) => {
      const msg = String(err?.message || err?.code || '');
      locallyDirtyNodes.add(root);
      if (/permission_denied/i.test(msg)) {
        firebaseWriteBlocked = true;
        notifyConnectionListeners();
        notifyWriteBlocked(cleanPath, err);
        return { ok: false, blocked: true, error: msg };
      }
      enqueueWrite({ kind: 'update', path: cleanPath, data: cleanPatch });
      return { ok: false, queued: true, error: msg };
    });

  return Promise.all([backendPromise, fbPromise]);
}

export function syncPushWithId(rootPath, itemData) {
  const cleanRoot = validateFirebasePath(rootPath);
  if (!cleanRoot) return { id: '', payload: itemData, promise: Promise.resolve([]) };
  let id = '';
  try {
    const newRef = push(ref(db, cleanRoot));
    id = newRef.key || '';
  } catch {
    id = '';
  }
  if (!id) id = generateCode(cleanRoot.slice(0, 3).toUpperCase());

  const payload = sanitizeFirebaseData({ ...itemData, id });
  setNestedCachedValue(cleanRoot, id, payload);
  broadcastNodeChange(cleanRoot);

  const fullPath = `${cleanRoot}/${id}`;
  const backendPromise = backendAvailable ? sendToBackendApi('PUT', fullPath, payload) : Promise.resolve(null);
  if (isOfflineNow()) {
    locallyDirtyNodes.add(cleanRoot);
    enqueueWrite({ kind: 'set', path: fullPath, data: payload });
    return { id, payload, promise: Promise.all([backendPromise, Promise.resolve({ queued: true, id })]) };
  }
  const fbPromise = set(ref(db, fullPath), payload)
    .then(() => {
      locallyDirtyNodes.delete(cleanRoot);
      firebaseWriteBlocked = false;
      cloudWriteVerified = true;
      notifyConnectionListeners();
      return { ok: true, id };
    })
    .catch((err) => {
      const msg = String(err?.message || err?.code || '');
      locallyDirtyNodes.add(cleanRoot);
      if (/permission_denied/i.test(msg)) {
        firebaseWriteBlocked = true;
        notifyConnectionListeners();
        notifyWriteBlocked(fullPath, err);
        return { ok: false, blocked: true, id, error: msg };
      }
      enqueueWrite({ kind: 'set', path: fullPath, data: payload });
      return { ok: false, queued: true, id, error: msg };
    });

  return { id, payload, promise: Promise.all([backendPromise, fbPromise]) };
}

export function syncRemove(fullPath) {
  const cleanPath = validateFirebasePath(fullPath);
  if (!cleanPath) return Promise.resolve([]);
  const parts = cleanPath.split('/').filter(Boolean);
  const root = parts[0];
  if (parts.length === 1) {
    setCachedNode(root, {});
  } else if (parts.length > 1) {
    setNestedCachedValue(root, parts.slice(1).join('/'), null);
  }
  broadcastNodeChange(root);

  const backendPromise = backendAvailable ? sendToBackendApi('DELETE', cleanPath, null) : Promise.resolve(null);
  if (isOfflineNow()) {
    locallyDirtyNodes.add(root);
    enqueueWrite({ kind: 'remove', path: cleanPath, data: null });
    return Promise.all([backendPromise, Promise.resolve({ queued: true })]);
  }
  const fbPromise = remove(ref(db, cleanPath))
    .then(() => {
      locallyDirtyNodes.delete(root);
      firebaseWriteBlocked = false;
      cloudWriteVerified = true;
      notifyConnectionListeners();
      return { ok: true };
    })
    .catch((err) => {
      const msg = String(err?.message || err?.code || '');
      locallyDirtyNodes.add(root);
      if (/permission_denied/i.test(msg)) {
        firebaseWriteBlocked = true;
        notifyConnectionListeners();
        notifyWriteBlocked(cleanPath, err);
        return { ok: false, blocked: true, error: msg };
      }
      enqueueWrite({ kind: 'remove', path: cleanPath, data: null });
      return { ok: false, queued: true, error: msg };
    });

  return Promise.all([backendPromise, fbPromise]);
}

export function syncAudit(action, category, detail, actor = 'Admin', beforeVal = null, afterVal = null) {
  const entry = {
    action: String(action || 'EVENT'),
    category: String(category || 'SYSTEM'),
    detail: String(detail || ''),
    actor: String(actor || 'Admin'),
    before: beforeVal,
    after: afterVal,
    timestamp: Date.now()
  };
  const res = syncPushWithId('auditLogs', entry);
  // Keep cached auditLogs capped at latest 100 entries
  const cached = getCachedNode('auditLogs', {});
  const entries = Object.values(cached || {}).filter(Boolean).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  if (entries.length > 100) {
    const trimmed = {};
    for (const item of entries.slice(0, 100)) {
      if (item.id) trimmed[item.id] = item;
    }
    setCachedNode('auditLogs', trimmed);
  }
  return res;
}

export async function syncRunTransaction(fullPath, updaterFn) {
  try {
    return await runTransaction(ref(db, fullPath), updaterFn);
  } catch {
    return null;
  }
}

if (auth) {
  onAuthStateChanged(auth, (user) => {
    currentAuthUser = user || null;
    if (user) {
      firebaseWriteBlocked = false;
      locallyDirtyNodes.clear();
      flushOfflineQueue();
    }
    notifyConnectionListeners();
  });
}

export function getFirebaseAuthUser() {
  return currentAuthUser;
}

export function formatFirebaseAuthError(err) {
  const code = String(err?.code || '');
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password or Anonymous Auth is disabled in Firebase Console -> Authentication -> Sign-in method.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Wrong email/password OR this user is not created yet in Firebase Auth. Try "Create Email Account" (min 6-char password) or use Testing Rules JSON.';
  }
  if (code === 'auth/weak-password') {
    return 'Firebase requires a password of at least 6 characters (shop PIN 8319 is too short for Email Auth).';
  }
  if (code === 'auth/email-already-in-use') {
    return 'This email already has a Firebase account — click "Sign In with Email" with its password.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many failed attempts. Wait a minute or use 1-Tap Anonymous / Testing Rules JSON.';
  }
  return err?.message || code || 'Firebase Auth error';
}

export async function authSignIn(email, password) {
  if (!auth) throw new Error('Firebase Auth module unavailable.');
  const cred = await signInWithEmailAndPassword(auth, String(email || '').trim(), String(password || ''));
  currentAuthUser = cred.user || null;
  firebaseWriteBlocked = false;
  locallyDirtyNodes.clear();
  await flushOfflineQueue();
  notifyConnectionListeners();
  return currentAuthUser;
}

export async function authCreateAccount(email, password) {
  if (!auth) throw new Error('Firebase Auth module unavailable.');
  const cred = await createUserWithEmailAndPassword(auth, String(email || '').trim(), String(password || ''));
  currentAuthUser = cred.user || null;
  firebaseWriteBlocked = false;
  locallyDirtyNodes.clear();
  await flushOfflineQueue();
  notifyConnectionListeners();
  return currentAuthUser;
}

export async function authSignInAnonymous() {
  if (!auth) throw new Error('Firebase Auth module unavailable.');
  if (currentAuthUser) return currentAuthUser;
  const cred = await signInAnonymously(auth);
  currentAuthUser = cred.user || null;
  firebaseWriteBlocked = false;
  locallyDirtyNodes.clear();
  await flushOfflineQueue();
  notifyConnectionListeners();
  return currentAuthUser;
}

export async function authSignOut() {
  if (!auth) return;
  await signOut(auth);
  currentAuthUser = null;
  notifyConnectionListeners();
}

export async function testFirebaseWrite() {
  try {
    await update(ref(db, 'settings'), { lastCloudCheckAt: Date.now() });
    firebaseWriteBlocked = false;
    cloudWriteVerified = true;
    notifyConnectionListeners();
    return { ok: true };
  } catch (err) {
    const msg = String(err?.message || err?.code || 'PERMISSION_DENIED');
    if (/permission_denied/i.test(msg)) {
      firebaseWriteBlocked = true;
      cloudWriteVerified = false;
      notifyConnectionListeners();
    }
    return { ok: false, error: msg };
  }
}

export { ref, onValue, set, push, update, remove, runTransaction };
