// Pushpa Car Gallery - Admin Command Workspace, Inline Rate/Image Studio, Unlimited Review Funnel & Full Audit Inspector
import {
  subscribeNode,
  subscribeConnectionStatus,
  subscribeWriteBlocked,
  isBackendAvailable,
  isFirebaseBlocked,
  syncSet,
  syncUpdate,
  syncPushWithId,
  syncRemove,
  syncAudit,
  authSignIn,
  authCreateAccount,
  authSignInAnonymous,
  authSignOut,
  testFirebaseWrite,
  formatFirebaseAuthError
} from './firebase-config.js?v=20261215g';
import {
  DEFAULT_SERVICES,
  DEFAULT_INVENTORY,
  DEFAULT_OFFERS,
  DEFAULT_WASH_JOBS,
  DEFAULT_SUPPLIERS,
  DEFAULT_SITE_MEDIA,
  DEFAULT_REVIEWS,
  buildSeedPayload
} from './seed-data.js?v=20261215g';
import {
  SHOP_INFO,
  PART_CATEGORIES,
  ADMIN_ITEM_CATEGORIES,
  STUDIO_PRESET_IMAGES,
  TIME_SLOTS,
  WASH_STAGES,
  normalizeWashStage,
  esc,
  sanitizeUrl,
  safeStorage,
  safeNum,
  safeDiv,
  formatINR,
  formatINRDecimal,
  formatDurationMMSS,
  computeEffectiveOfferPrice,
  computeMarginPct,
  isOfferActiveToday,
  buildWhatsAppUrl,
  buildUpiUri,
  renderQrCode,
  sha256Hex,
  getTodayDateKey,
  formatDateTime,
  generateCode,
  uploadImageSmart,
  generateReviewCommentsLocal,
  copyAndOpenGoogleReview,
  instantRandomGoogleReview,
  logAuditEvent,
  playNotificationChime,
  showToast,
  openConfirmModal,
  downloadTextFile
} from './utils.js?v=20261215g';

const LOCKOUT_STORAGE_KEY = 'pcg_admin_lockout_v1';
const CRITICAL_AUDIT_ACTIONS = new Set([
  'ADMIN_UNLOCK',
  'ADMIN_LOCK',
  'PIN_LOCKOUT',
  'PIN_CHANGED',
  'POS_BILL_SAVED',
  'BILL_VOIDED',
  'KHATA_SETTLED',
  'STOCK_IN',
  'STOCK_OUT',
  'STOCK_SALE',
  'STOCK_VOID_RESTORE',
  'BILLS_CLEARED',
  'DATA_CLEARANCE',
  'JSON_IMPORTED',
  'PART_DELETED',
  'SERVICE_DELETED',
  'OFFER_DELETED',
  'WASH_JOB_DELETED',
  'BOOKING_DELETED',
  'ORDER_DELETED',
  'EXPENSE_LOGGED',
  'EXPENSE_DELETED',
  'AUTH_SIGNIN'
]);

const savedLockState = safeStorage.get(LOCKOUT_STORAGE_KEY, { failedAttempts: 0, lockoutUntil: 0 });

const state = {
  unlocked: false,
  failedAttempts: safeNum(savedLockState?.failedAttempts, 0),
  lockoutUntil: safeNum(savedLockState?.lockoutUntil, 0),
  lockoutTimer: null,
  inactivityTimer: null,
  activeTab: 'pos',
  services: {},
  inventory: {},
  offers: {},
  washJobs: {},
  bookings: {},
  slotLocks: {},
  orders: {},
  bills: {},
  expenses: {},
  stockLogs: {},
  suppliers: {},
  siteMedia: { ...DEFAULT_SITE_MEDIA },
  reviews: {},
  auditLogs: {},
  settings: {
    shopName: SHOP_INFO.name,
    proprietor: SHOP_INFO.proprietor,
    address: SHOP_INFO.address,
    phone: SHOP_INFO.phone,
    upiId: SHOP_INFO.upiId,
    gstin: SHOP_INFO.defaultGstin,
    googleReviewUrl: SHOP_INFO.googleReviewUrl,
    defaultBayCapacity: SHOP_INFO.defaultBayCapacity,
    lastBillSeq: 2603,
    autoLockMinutes: 15,
    adminPinHash: ''
  },
  // POS state
  posSearch: '',
  posFilter: 'all',
  posVehicle: 'SUV',
  posCart: [],
  posDiscountMode: 'rs',
  posPaymentMode: 'Cash',
  posPrintFormat: '80mm',
  posLinkedJobId: '',
  lastBill: null,
  // Live Bays, Analytics, Logs, Reviews & Audit state
  bayFilter: 'active',
  baySearch: '',
  bkgSearch: '',
  bkgFilter: 'all',
  anaPeriod: '30d',
  logTypeFilter: 'ALL',
  logSearch: '',
  billsSearch: '',
  reviewsSearch: '',
  reviewsAdmFilter: 'all',
  auditCategory: 'ALL',
  auditSearch: '',
  lockDate: getTodayDateKey(),
  charts: { rev: null, pay: null, top: null },
  knownBookingIds: new Set(),
  knownOrderIds: new Set(),
  initialDataLoaded: false
};

function recordAudit(action, category, detail, beforeVal = null, afterVal = null) {
  if (!CRITICAL_AUDIT_ACTIONS.has(action)) return;
  const localEntry = logAuditEvent(action, detail, {
    category,
    actor: 'Admin',
    before: beforeVal,
    after: afterVal
  });
  const res = syncAudit(action, category, detail, 'Admin', beforeVal, afterVal);
  if (res && res.payload) {
    state.auditLogs[res.id] = res.payload;
  } else {
    state.auditLogs[localEntry.id] = localEntry;
  }
  // Keep in-memory auditLogs capped at 100 latest entries
  const sorted = Object.values(state.auditLogs || {})
    .filter(Boolean)
    .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0))
    .slice(0, 100);
  const capped = {};
  sorted.forEach((e) => {
    if (e.id) capped[e.id] = e;
  });
  state.auditLogs = capped;
  if (state.activeTab === 'audit') renderAuditInspector();
}

function getGoogleReviewUrl() {
  return sanitizeUrl(
    state.siteMedia?.googleReviewUrl || state.settings?.googleReviewUrl || SHOP_INFO.googleReviewUrl,
    SHOP_INFO.googleReviewUrl
  );
}

// ---------------- PIN GATE & AUTO-LOCK ----------------
async function verifyAdminPin(pinInput) {
  const entered = String(pinInput || '').trim();
  if (!entered) return false;
  const enteredHash = await sha256Hex(entered);
  const storedHash = state.settings.adminPinHash;
  if (storedHash) return enteredHash === storedHash;
  const defaultHash = await sha256Hex(SHOP_INFO.defaultPin);
  return enteredHash === defaultHash;
}

function resetInactivityTimer() {
  if (state.inactivityTimer) window.clearTimeout(state.inactivityTimer);
  if (!state.unlocked) return;
  const mins = Math.max(1, safeNum(state.settings.autoLockMinutes, 15));
  state.inactivityTimer = window.setTimeout(() => {
    lockWorkspace('Session locked automatically due to inactivity.');
  }, mins * 60 * 1000);
}

function saveLockoutState() {
  safeStorage.set(LOCKOUT_STORAGE_KEY, {
    failedAttempts: state.failedAttempts,
    lockoutUntil: state.lockoutUntil
  });
}

function startLockoutCountdown(errEl, btn) {
  if (btn) btn.disabled = true;
  if (state.lockoutTimer) window.clearInterval(state.lockoutTimer);
  const updateLockMsg = () => {
    const left = Math.ceil((state.lockoutUntil - Date.now()) / 1000);
    if (left <= 0) {
      window.clearInterval(state.lockoutTimer);
      state.lockoutTimer = null;
      state.lockoutUntil = 0;
      saveLockoutState();
      if (btn) btn.disabled = false;
      if (errEl) errEl.classList.add('hidden');
    } else if (errEl) {
      errEl.textContent = `Locked for ${left}s after 5 incorrect PIN attempts.`;
      errEl.classList.remove('hidden');
    }
  };
  updateLockMsg();
  state.lockoutTimer = window.setInterval(updateLockMsg, 500);
}

function lockWorkspace(reason = 'Workspace locked.') {
  state.unlocked = false;
  if (state.inactivityTimer) window.clearTimeout(state.inactivityTimer);
  document.getElementById('admin-shell')?.classList.add('hidden');
  document.getElementById('pin-gate-overlay')?.classList.remove('hidden');
  const inp = document.getElementById('pin-gate-input');
  if (inp) {
    inp.value = '';
    inp.focus();
  }
  recordAudit('ADMIN_LOCK', 'SECURITY', reason);
}

function unlockWorkspace() {
  state.unlocked = true;
  state.failedAttempts = 0;
  state.lockoutUntil = 0;
  saveLockoutState();
  document.getElementById('pin-gate-overlay')?.classList.add('hidden');
  document.getElementById('admin-shell')?.classList.remove('hidden');
  document.getElementById('pin-gate-error')?.classList.add('hidden');
  resetInactivityTimer();
  recordAudit('ADMIN_UNLOCK', 'SECURITY', 'Executive workspace unlocked');
  testFirebaseWrite().catch(() => {});
  renderAll();
}

function initPinGate() {
  const form = document.getElementById('pin-gate-form');
  const input = document.getElementById('pin-gate-input');
  const errEl = document.getElementById('pin-gate-error');
  const btn = document.getElementById('pin-gate-submit');
  const toggleVis = document.getElementById('pin-gate-toggle-vis');
  const resetCacheBtn = document.getElementById('pin-gate-reset-cache');

  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Unlock Admin Workspace';
  }

  toggleVis?.addEventListener('click', () => {
    if (!input) return;
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    toggleVis.textContent = isHidden ? 'Hide PIN' : 'Show PIN';
  });

  resetCacheBtn?.addEventListener('click', () => {
    safeStorage.remove('pcg_rtdb_cache_v1');
    safeStorage.remove('pcg_rtdb_queue_v1');
    safeStorage.remove(LOCKOUT_STORAGE_KEY);
    state.failedAttempts = 0;
    state.lockoutUntil = 0;
    showToast('Local cache cleared. Reloading fresh config...', 'info');
    window.setTimeout(() => window.location.reload(), 400);
  });

  if (Date.now() < state.lockoutUntil) {
    startLockoutCountdown(errEl, btn);
  }

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now < state.lockoutUntil) {
      startLockoutCountdown(errEl, btn);
      return;
    }

    const ok = await verifyAdminPin(input?.value || '');
    if (ok) {
      unlockWorkspace();
      return;
    }

    state.failedAttempts += 1;
    if (state.failedAttempts >= 5) {
      state.lockoutUntil = Date.now() + 30000;
      state.failedAttempts = 0;
      saveLockoutState();
      recordAudit('PIN_LOCKOUT', 'SECURITY', '30-second brute-force lockout triggered');
      startLockoutCountdown(errEl, btn);
    } else {
      saveLockoutState();
      if (errEl) {
        errEl.textContent = `Incorrect PIN (${state.failedAttempts}/5 attempts used).`;
        errEl.classList.remove('hidden');
      }
    }
    if (input) input.value = '';
  });

  ['click', 'keydown', 'mousemove', 'touchstart'].forEach((evt) => {
    window.addEventListener(evt, resetInactivityTimer, { passive: true });
  });

  document.getElementById('lock-now-btn')?.addEventListener('click', () => {
    lockWorkspace('Locked manually by owner');
  });
}

function closeMobileSidebar() {
  const sidebar = document.getElementById('admin-sidebar');
  const backdrop = document.getElementById('mobile-sidebar-backdrop');
  sidebar?.classList.add('hidden');
  sidebar?.classList.remove('flex');
  backdrop?.classList.add('hidden');
}

function toggleMobileSidebar() {
  const sidebar = document.getElementById('admin-sidebar');
  const backdrop = document.getElementById('mobile-sidebar-backdrop');
  if (!sidebar) return;
  const isHidden = sidebar.classList.contains('hidden');
  if (isHidden) {
    sidebar.classList.remove('hidden');
    sidebar.classList.add('flex');
    backdrop?.classList.remove('hidden');
  } else {
    closeMobileSidebar();
  }
}

// ---------------- NAVIGATION & CLOCK ----------------
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.admin-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.className = active
      ? 'admin-tab w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-colors bg-amber-500 text-slate-950'
      : 'admin-tab w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors text-slate-300 hover:bg-slate-800 hover:text-white';
  });
  document.querySelectorAll('.admin-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  if (window.innerWidth < 1024) {
    closeMobileSidebar();
  }
  if (tabName === 'analytics') renderAnalytics();
  if (tabName === 'bays') renderWashJobs();
  if (tabName === 'audit') renderAuditInspector();
  if (tabName === 'reviews') renderAdminReviews();
}

function startClock() {
  const clockEl = document.getElementById('live-clock');
  const tick = () => {
    if (clockEl) {
      clockEl.textContent = new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
    }
  };
  tick();
  window.setInterval(tick, 1000);
}

// ---------------- COUNTER POS ----------------
function getServicePrice(srv, vehicle) {
  return safeNum(srv?.prices?.[vehicle], safeNum(srv?.prices?.SUV, 0));
}

function getNextSequentialBillNo() {
  let maxNum = Math.max(2600, safeNum(state.settings?.lastBillSeq, 2600));
  Object.values(state.bills || {}).forEach((b) => {
    const m = /(\d+)$/.exec(String(b?.billNo || ''));
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  });
  const nextSeq = maxNum + 1;
  state.settings.lastBillSeq = nextSeq;
  syncUpdate('settings', { lastBillSeq: nextSeq });
  return `PCG-INV-${String(nextSeq).padStart(4, '0')}`;
}

function renderPosImportJobsDropdown() {
  const sel = document.getElementById('pos-import-job-select');
  if (!sel) return;
  const jobs = Object.values(state.washJobs || {})
    .filter((j) => j && !j.billed)
    .sort((a, b) => safeNum(b.startedAt, 0) - safeNum(a.startedAt, 0));
  const prev = sel.value;
  sel.innerHTML =
    '<option value="">Import Active/Done Wash Job...</option>' +
    jobs
      .map(
        (j) =>
          `<option value="${esc(j.id)}">${esc(j.vehicleNumber)} • ${esc(j.customerName)} (${esc(j.status)})</option>`
      )
      .join('');
  if (prev && jobs.some((j) => j.id === prev)) sel.value = prev;
}

function loadWashJobIntoPos(jobId) {
  const j = state.washJobs?.[jobId];
  if (!j) return;
  state.posVehicle = j.vehicleType || 'SUV';
  state.posLinkedJobId = j.id;
  if (document.getElementById('pos-cust-name')) document.getElementById('pos-cust-name').value = j.customerName || '';
  if (document.getElementById('pos-cust-phone')) document.getElementById('pos-cust-phone').value = j.phone || '';
  if (document.getElementById('pos-cust-reg')) document.getElementById('pos-cust-reg').value = j.vehicleNumber || '';

  const srv = j.serviceId ? state.services[j.serviceId] : null;
  const basePrice = safeNum(j.totalEstimate, srv ? getServicePrice(srv, state.posVehicle) : 0);
  const pricing = srv
    ? computeEffectiveOfferPrice(basePrice, srv, 'service', state.offers)
    : { originalPrice: basePrice, finalPrice: basePrice, savings: 0 };

  state.posCart.push({
    id: srv ? srv.id : generateCode('SRV'),
    kind: srv ? 'service' : 'custom',
    name: `${j.serviceName || 'Wash Service'} (${state.posVehicle})`,
    qty: 1,
    unitPrice: pricing.originalPrice || basePrice,
    itemDiscount: pricing.savings,
    unitCost: Math.round((pricing.finalPrice || basePrice) * 0.25)
  });

  switchTab('pos');
  renderPosCatalog();
  renderPosCart();
  showToast(`Imported ${j.vehicleNumber} (${j.jobCode || 'Wash Job'}) into POS.`, 'success');
}

function renderPosCatalog() {
  renderPosImportJobsDropdown();
  document.querySelectorAll('.pos-filter-tab').forEach((btn) => {
    const active = btn.dataset.posFilter === state.posFilter;
    btn.className = active
      ? 'pos-filter-tab px-3 py-1 rounded-lg text-xs font-semibold bg-slate-900 text-white'
      : 'pos-filter-tab px-3 py-1 rounded-lg text-xs font-semibold text-slate-600';
  });

  document.querySelectorAll('.pos-veh-tab').forEach((btn) => {
    const active = btn.dataset.posVeh === state.posVehicle;
    btn.className = active
      ? 'pos-veh-tab px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950'
      : 'pos-veh-tab px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600';
  });

  const grid = document.getElementById('pos-catalog-grid');
  if (!grid) return;

  const q = state.posSearch.trim().toLowerCase();
  const entries = [];

  if (state.posFilter === 'all' || state.posFilter === 'service') {
    Object.values(state.services || {}).forEach((srv) => {
      if (!srv || srv.active === false) return;
      if (q && !`${srv.name} ${srv.category}`.toLowerCase().includes(q)) return;
      const basePrice = getServicePrice(srv, state.posVehicle);
      const pricing = computeEffectiveOfferPrice(basePrice, srv, 'service', state.offers);
      entries.push({
        kind: 'service',
        id: srv.id,
        name: srv.name,
        sub: `${srv.category} | ${state.posVehicle}`,
        price: pricing.finalPrice,
        originalPrice: pricing.originalPrice,
        badgeText: pricing.badgeText,
        cost: Math.round(pricing.finalPrice * 0.25),
        stock: null
      });
    });
  }

  if (state.posFilter === 'all' || state.posFilter === 'part') {
    Object.values(state.inventory || {}).forEach((item) => {
      if (!item || item.active === false) return;
      if (q && !`${item.name} ${item.sku} ${item.barcode || ''} ${item.category}`.toLowerCase().includes(q)) return;
      const baseSell = safeNum(item.sellingPrice, 0);
      const pricing = computeEffectiveOfferPrice(baseSell, item, 'part', state.offers);
      entries.push({
        kind: 'part',
        id: item.id,
        name: item.name,
        sub: `${item.sku}${item.barcode ? ` / ${item.barcode}` : ''} | ${item.category}`,
        price: pricing.finalPrice,
        originalPrice: pricing.originalPrice,
        badgeText: pricing.badgeText,
        cost: safeNum(item.costingPrice, 0),
        stock: Math.max(0, safeNum(item.stockQty, 0))
      });
    });
  }

  if (entries.length === 0) {
    grid.innerHTML =
      '<div class="col-span-full p-6 text-center text-xs text-slate-500">No services or spare parts matched. Seed default catalog in Catalog tab if empty.</div>';
    return;
  }

  grid.innerHTML = entries
    .map((e) => {
      const out = e.kind === 'part' && e.stock <= 0;
      return `
        <button type="button" ${out ? 'disabled' : ''} data-pos-add="${esc(e.kind)}:${esc(e.id)}" class="p-3 rounded-xl border text-left transition-colors flex flex-col justify-between ${
          out
            ? 'bg-slate-100 border-slate-200 opacity-50 cursor-not-allowed'
            : 'bg-white border-slate-200 hover:border-amber-500 hover:bg-amber-50/30'
        }">
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] font-bold ${e.kind === 'service' ? 'text-amber-700' : 'text-emerald-700'}">${esc(e.kind === 'service' ? 'Service' : 'Spare Part')}</span>
              ${
                e.stock !== null
                  ? `<span class="text-[11px] font-semibold tabular-nums ${e.stock <= 3 ? 'text-red-700' : 'text-slate-500'}">Stock: ${e.stock}</span>`
                  : e.badgeText
                    ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">${esc(e.badgeText)}</span>`
                    : ''
              }
            </div>
            <p class="mt-1 text-xs font-bold text-slate-900 line-clamp-2">${esc(e.name)}</p>
            <p class="mt-0.5 text-[11px] text-slate-500 truncate">${esc(e.sub)}</p>
          </div>
          <div class="mt-2 flex items-baseline gap-1.5">
            <p class="font-display text-xl font-bold text-slate-900 tabular-nums">${esc(formatINR(e.price))}</p>
            ${e.originalPrice > e.price ? `<span class="text-[11px] text-slate-400 line-through tabular-nums">${esc(formatINR(e.originalPrice))}</span>` : ''}
          </div>
        </button>
      `;
    })
    .join('');
}

function getLineGross(line) {
  const qty = Math.max(1, safeNum(line.qty, 1));
  const price = Math.max(0, safeNum(line.unitPrice, 0));
  const disc = Math.min(price * qty, Math.max(0, safeNum(line.itemDiscount, 0)));
  return Math.max(0, price * qty - disc);
}

function computePosTotals() {
  const subtotal = state.posCart.reduce((sum, line) => sum + getLineGross(line), 0);
  const rawDisc = Math.max(0, safeNum(document.getElementById('pos-discount-val')?.value, 0));
  const discount = state.posDiscountMode === 'pct' ? Math.min(subtotal, Math.round((subtotal * Math.min(100, rawDisc)) / 100)) : Math.min(subtotal, rawDisc);
  const taxable = Math.max(0, subtotal - discount);
  const gstEnabled = Boolean(document.getElementById('pos-gst-toggle')?.checked);
  const gstAmount = gstEnabled ? Math.round(taxable * 0.18 * 100) / 100 : 0;
  const cgstAmount = gstEnabled ? Math.round((gstAmount / 2) * 100) / 100 : 0;
  const sgstAmount = gstEnabled ? Math.round((gstAmount - cgstAmount) * 100) / 100 : 0;
  const grandTotal = Math.round(taxable + gstAmount);
  const totalCost = state.posCart.reduce((sum, line) => sum + safeNum(line.unitCost, 0) * Math.max(1, safeNum(line.qty, 1)), 0);
  const profit = Math.round(taxable - totalCost);
  const cashGiven = Math.max(0, safeNum(document.getElementById('pos-cash-given')?.value, 0));
  const changeReturned = state.posPaymentMode === 'Cash' && cashGiven > grandTotal ? cashGiven - grandTotal : 0;

  return { subtotal, discount, gstEnabled, gstAmount, cgstAmount, sgstAmount, grandTotal, profit, cashGiven, changeReturned };
}

function renderPosCart() {
  const list = document.getElementById('pos-cart-list');
  if (list) {
    if (state.posCart.length === 0) {
      list.innerHTML =
        '<div class="h-full flex items-center justify-center text-xs text-slate-500 text-center p-6">Tap any service, scan barcode, or import a wash job above to build a bill.</div>';
    } else {
      list.innerHTML = state.posCart
        .map((line, idx) => {
          const lineTotal = getLineGross(line);
          return `
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
              <div class="flex items-center justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <p class="font-bold text-slate-900 truncate">${esc(line.name)}</p>
                  <p class="text-[11px] text-slate-500 tabular-nums">${esc(formatINR(line.unitPrice))} each</p>
                </div>
                <div class="flex items-center gap-1">
                  <button type="button" data-cart-op="dec" data-idx="${idx}" class="w-6 h-6 rounded bg-white border border-slate-300 font-bold">-</button>
                  <input type="number" min="1" data-cart-qty="${idx}" value="${esc(line.qty)}" aria-label="Item quantity" class="w-10 text-center font-bold tabular-nums py-0.5 rounded border border-slate-300 bg-white" />
                  <button type="button" data-cart-op="inc" data-idx="${idx}" class="w-6 h-6 rounded bg-white border border-slate-300 font-bold">+</button>
                </div>
                <span class="w-16 text-right font-bold tabular-nums">${esc(formatINR(lineTotal))}</span>
                <button type="button" data-cart-op="del" data-idx="${idx}" class="text-red-700 font-bold px-1" aria-label="Remove line">x</button>
              </div>
              <div class="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Item Discount (₹):</span>
                <input type="number" min="0" step="1" data-cart-disc="${idx}" value="${esc(safeNum(line.itemDiscount, 0))}" aria-label="Item discount" class="w-20 px-2 py-0.5 rounded border border-slate-300 bg-white text-right tabular-nums text-slate-900" />
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  const totals = computePosTotals();
  const totalEl = document.getElementById('pos-grand-total');
  const changeEl = document.getElementById('pos-change-return');
  const gstBox = document.getElementById('pos-gst-breakdown');
  const cgstLabel = document.getElementById('pos-cgst-label');
  const sgstLabel = document.getElementById('pos-sgst-label');
  if (totalEl) totalEl.textContent = formatINR(totals.grandTotal);
  if (changeEl) changeEl.textContent = formatINR(totals.changeReturned);
  if (gstBox) {
    gstBox.classList.toggle('hidden', !totals.gstEnabled);
    if (cgstLabel) cgstLabel.textContent = `CGST (9%): ${formatINRDecimal(totals.cgstAmount)}`;
    if (sgstLabel) sgstLabel.textContent = `SGST (9%): ${formatINRDecimal(totals.sgstAmount)}`;
  }

  document.querySelectorAll('.pos-pay-btn').forEach((btn) => {
    const active = btn.dataset.pay === state.posPaymentMode;
    btn.className = active
      ? 'pos-pay-btn py-1.5 rounded-xl border text-[11px] font-bold bg-slate-900 text-white border-slate-900'
      : 'pos-pay-btn py-1.5 rounded-xl border text-[11px] font-semibold bg-white text-slate-800 border-slate-300';
  });

  document.querySelectorAll('.pos-fmt-btn').forEach((btn) => {
    const active = btn.dataset.fmt === state.posPrintFormat;
    btn.className = active
      ? 'pos-fmt-btn px-2 py-1 rounded-md font-bold bg-slate-900 text-white'
      : 'pos-fmt-btn px-2 py-1 rounded-md font-semibold text-slate-600';
  });

  const cashRow = document.getElementById('pos-cash-row');
  const upiPrev = document.getElementById('pos-upi-preview');
  const upiQr = document.getElementById('pos-upi-qr-box');
  const upiVpa = document.getElementById('pos-upi-vpa-label');
  const upiAmt = document.getElementById('pos-upi-amt-label');

  if (cashRow) cashRow.classList.toggle('hidden', state.posPaymentMode !== 'Cash' && state.posPaymentMode !== 'Split');
  if (upiPrev) {
    const showUpi = state.posPaymentMode === 'UPI' || state.posPaymentMode === 'Split';
    upiPrev.classList.toggle('hidden', !showUpi);
    if (showUpi) {
      const upiAmount =
        state.posPaymentMode === 'Split'
          ? Math.max(0, totals.grandTotal - totals.cashGiven)
          : totals.grandTotal;
      const vpa = state.settings.upiId || SHOP_INFO.upiId;
      if (upiVpa) upiVpa.textContent = vpa;
      if (upiAmt) upiAmt.textContent = `Payable via UPI: ${formatINR(upiAmount)}`;
      renderQrCode(upiQr, buildUpiUri({ vpa, name: state.settings.shopName, amount: upiAmount, note: 'Pushpa Car Gallery Bill' }), 86);
    }
  }
}

function buildReceiptHtml(bill, format = state.posPrintFormat) {
  const shopName = state.settings.shopName || SHOP_INFO.name;
  const shopAddr = state.settings.address || SHOP_INFO.address;
  const shopPhone = state.settings.phone || SHOP_INFO.phone;
  const vpa = state.settings.upiId || SHOP_INFO.upiId;
  const logoSrc = sanitizeUrl(state.siteMedia?.logo, 'pushpacarlogo.jpg');
  const showGstin = Boolean(bill.gstEnabled && state.settings.gstin);
  const cgst = bill.cgstAmount !== undefined ? bill.cgstAmount : Math.round((safeNum(bill.gstAmount, 0) / 2) * 100) / 100;
  const sgst = bill.sgstAmount !== undefined ? bill.sgstAmount : Math.round((safeNum(bill.gstAmount, 0) - cgst) * 100) / 100;

  if (format === 'warranty') {
    const hasCoating = (bill.items || []).some((i) => /ceramic|ppf|graphene|teflon/i.test(i.name));
    return `
      <div class="print-sheet-warranty bg-white">
        <div class="flex items-center justify-between border-b-2 border-amber-700 pb-4">
          <div class="flex items-center gap-3">
            <img src="${esc(logoSrc)}" alt="Logo" class="w-16 h-16 rounded-xl object-cover" />
            <div>
              <h1 style="font-family:var(--font-display); font-size:24px; font-weight:700; margin:0;">${esc(shopName)}</h1>
              <p style="font-size:11px; color:#555; margin:2px 0 0;">Official Coating &amp; Protection Warranty Certificate</p>
            </div>
          </div>
          <div style="text-align:right; font-size:11px;">
            <p><strong>Cert Ref:</strong> ${esc(bill.billNo)}</p>
            <p><strong>Issued:</strong> ${esc(formatDateTime(bill.timestamp))}</p>
          </div>
        </div>
        <div style="margin:20px 0; padding:14px; background:#F8FAFC; border:1px solid #CBD5E1;">
          <p><strong>Client Name:</strong> ${esc(bill.customerName || 'Valued Guest')} (${esc(bill.phone || '-')})</p>
          <p style="margin-top:4px;"><strong>Vehicle Registration:</strong> ${esc(bill.vehicleNumber || '-')}</p>
          <p style="margin-top:4px;"><strong>Studio Protection Applied:</strong> ${esc((bill.items || []).map((i) => i.name).join(', '))}</p>
        </div>
        <p style="font-size:12px; line-height:1.6;">
          ${
            hasCoating
              ? 'This certifies that the above vehicle received genuine multi-stage preparation and protective studio application at Pushpa Car Gallery, Khammam. Avoid harsh alkaline washes for 7 days and schedule your annual inspection.'
              : 'This certifies genuine service and warranty-backed component fitment completed at Pushpa Car Gallery, Khammam.'
          }
        </p>
        <div style="margin-top:28px; display:flex; justify-content:space-between; align-items:flex-end;">
          <div style="font-size:11px;">
            <p><strong>${esc(shopName)}</strong> | Proprietor: ${esc(state.settings.proprietor || SHOP_INFO.proprietor)}</p>
            <p>${esc(shopAddr)}</p>
            <p>Phone: ${esc(shopPhone)}</p>
          </div>
          <div style="text-align:center;">
            <p style="border-top:1px solid #111; padding-top:4px; font-size:11px;">Authorized Studio Signature</p>
          </div>
        </div>
      </div>
    `;
  }

  if (format === 'a4') {
    return `
      <div class="print-sheet-a4 bg-white p-8 border border-black/15">
        <div class="flex justify-between items-start border-b border-black/20 pb-4">
          <div class="flex items-center gap-3">
            <img src="${esc(logoSrc)}" alt="Logo" class="w-14 h-14 rounded-lg object-cover" />
            <div>
              <h1 style="font-size:20px; font-weight:700; margin:0;">${esc(shopName)}</h1>
              <p style="font-size:11px; color:#444;">${esc(shopAddr)}</p>
              <p style="font-size:11px; color:#444;">Phone: ${esc(shopPhone)} | UPI: ${esc(vpa)}</p>
              ${showGstin ? `<p style="font-size:11px; font-weight:700;">GSTIN: ${esc(state.settings.gstin)}</p>` : ''}
            </div>
          </div>
          <div style="text-align:right; font-size:12px;">
            <p style="font-size:15px; font-weight:700;">${bill.gstEnabled ? 'TAX INVOICE' : 'RETAIL ESTIMATE / INVOICE'}</p>
            <p>Bill No: <strong>${esc(bill.billNo)}</strong></p>
            <p>${esc(formatDateTime(bill.timestamp))}</p>
          </div>
        </div>
        <div style="margin:14px 0; font-size:12px;">
          <strong>Customer:</strong> ${esc(bill.customerName || 'Walk-In Guest')} &nbsp;|&nbsp;
          <strong>Phone:</strong> ${esc(bill.phone || '-')} &nbsp;|&nbsp;
          <strong>Vehicle:</strong> ${esc(bill.vehicleNumber || '-')}
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <thead>
            <tr style="border-bottom:1.5px solid #111; text-align:left;">
              <th style="padding:6px 4px;">Item / Service</th>
              <th style="padding:6px 4px; text-align:center;">Qty</th>
              <th style="padding:6px 4px; text-align:right;">Rate</th>
              <th style="padding:6px 4px; text-align:right;">Disc</th>
              <th style="padding:6px 4px; text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            ${(bill.items || [])
              .map(
                (it) => `
                <tr style="border-bottom:1px solid #ddd;">
                  <td style="padding:6px 4px;">${esc(it.name)}</td>
                  <td style="padding:6px 4px; text-align:center;">${esc(it.qty)}</td>
                  <td style="padding:6px 4px; text-align:right;">${esc(formatINR(it.unitPrice))}</td>
                  <td style="padding:6px 4px; text-align:right;">${safeNum(it.itemDiscount, 0) > 0 ? '-' + esc(formatINR(it.itemDiscount)) : '-'}</td>
                  <td style="padding:6px 4px; text-align:right;">${esc(formatINR(getLineGross(it)))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
        <div style="margin-top:16px; display:flex; justify-content:space-between; align-items:flex-start;">
          <div class="flex items-center gap-3">
            <div data-receipt-qr="1"></div>
            <div style="font-size:11px;">
              <p><strong>Scan to Pay via UPI</strong></p>
              <p>${esc(vpa)}</p>
              <p style="margin-top:4px; color:#b45309; font-weight:600;">Loved our craft? Rate us 5★ on Google!</p>
              <p style="margin-top:4px; color:#555;">${esc(SHOP_INFO.devCreditText)}</p>
            </div>
          </div>
          <div style="width:250px; font-size:12px;">
            <div style="display:flex; justify-content:space-between;"><span>Subtotal</span><span>${esc(formatINR(bill.subtotal))}</span></div>
            ${bill.discount > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Bill Discount</span><span>-${esc(formatINR(bill.discount))}</span></div>` : ''}
            ${
              bill.gstEnabled
                ? `<div style="display:flex; justify-content:space-between;"><span>CGST (9%)</span><span>${esc(formatINRDecimal(cgst))}</span></div>
                   <div style="display:flex; justify-content:space-between;"><span>SGST (9%)</span><span>${esc(formatINRDecimal(sgst))}</span></div>`
                : ''
            }
            <div style="display:flex; justify-content:space-between; font-size:16px; font-weight:700; border-top:1.5px solid #111; margin-top:6px; padding-top:6px;">
              <span>Grand Total</span><span>${esc(formatINR(bill.grandTotal))}</span>
            </div>
            <p style="margin-top:4px; font-size:11px; color:#444;">Mode: ${esc(bill.paymentMode)}</p>
          </div>
        </div>
      </div>
    `;
  }

  const sheetCls = format === '58mm' || format === '55mm' ? 'print-sheet-58mm' : 'print-sheet-80mm';
  return `
    <div class="${sheetCls} bg-white p-3 border border-black/15">
      <div style="text-align:center;">
        <img src="${esc(logoSrc)}" alt="Logo" style="width:44px; height:44px; margin:0 auto 4px; border-radius:6px; object-fit:cover;" />
        <div style="font-weight:700; font-size:13px;">${esc(shopName)}</div>
        <div>Bypass Rd, Raparthi Nagar, Khammam</div>
        <div>Tel: ${esc(shopPhone)}</div>
        ${showGstin ? `<div>GSTIN: ${esc(state.settings.gstin)}</div>` : ''}
      </div>
      <div style="border-top:1px dashed #000; border-bottom:1px dashed #000; margin:6px 0; padding:4px 0;">
        <div>Bill: <strong>${esc(bill.billNo)}</strong></div>
        <div>Date: ${esc(formatDateTime(bill.timestamp))}</div>
        <div>Cust: ${esc(bill.customerName || 'Walk-In')} (${esc(bill.vehicleNumber || '-')})</div>
      </div>
      <table style="width:100%; border-collapse:collapse;">
        ${(bill.items || [])
          .map(
            (it) => `
            <tr>
              <td style="padding:2px 0;">${esc(it.name)} x${esc(it.qty)}${safeNum(it.itemDiscount, 0) > 0 ? ` (-${esc(formatINR(it.itemDiscount))})` : ''}</td>
              <td style="text-align:right; padding:2px 0;">${esc(formatINR(getLineGross(it)))}</td>
            </tr>`
          )
          .join('')}
      </table>
      <div style="border-top:1px dashed #000; margin-top:6px; padding-top:4px;">
        <div style="display:flex; justify-content:space-between;"><span>Subtotal</span><span>${esc(formatINR(bill.subtotal))}</span></div>
        ${bill.discount > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Discount</span><span>-${esc(formatINR(bill.discount))}</span></div>` : ''}
        ${
          bill.gstEnabled
            ? `<div style="display:flex; justify-content:space-between;"><span>CGST 9%</span><span>${esc(formatINRDecimal(cgst))}</span></div>
               <div style="display:flex; justify-content:space-between;"><span>SGST 9%</span><span>${esc(formatINRDecimal(sgst))}</span></div>`
            : ''
        }
        <div style="display:flex; justify-content:space-between; font-weight:700; font-size:13px; margin-top:2px;">
          <span>TOTAL</span><span>${esc(formatINR(bill.grandTotal))}</span>
        </div>
        <div>Mode: ${esc(bill.paymentMode)}${bill.changeReturned > 0 ? ` | Change: ${esc(formatINR(bill.changeReturned))}` : ''}</div>
      </div>
      <div style="text-align:center; margin-top:8px;">
        <div data-receipt-qr="1" style="display:inline-block;"></div>
        <div style="margin-top:4px;">UPI: ${esc(vpa)}</div>
        <div style="margin-top:4px;">Thank you for choosing Pushpa Car Gallery</div>
        <div style="margin-top:2px; font-size:9px;">${esc(SHOP_INFO.devCreditText)}</div>
      </div>
    </div>
  `;
}

function mountReceiptInto(container, bill, format) {
  if (!container) return;
  container.innerHTML = buildReceiptHtml(bill, format);
  const qrEl = container.querySelector('[data-receipt-qr]');
  if (qrEl) {
    renderQrCode(
      qrEl,
      buildUpiUri({ vpa: state.settings.upiId || SHOP_INFO.upiId, name: state.settings.shopName, amount: bill.grandTotal, note: bill.billNo }),
      format === '58mm' || format === '55mm' ? 76 : 96,
      '#000000'
    );
  }
}

function finalizePosBill({ printAfterSave = false } = {}) {
  if (state.posCart.length === 0) {
    showToast('Add at least one service or spare part to bill.', 'warning');
    return;
  }

  const totals = computePosTotals();
  const customerName = document.getElementById('pos-cust-name')?.value.trim() || 'Walk-In Guest';
  const phone = document.getElementById('pos-cust-phone')?.value.trim() || '';
  const vehicleNumber = (document.getElementById('pos-cust-reg')?.value.trim() || '').toUpperCase();
  const billNo = getNextSequentialBillNo();

  const itemsSnapshot = state.posCart.map((l) => ({ ...l }));
  const billData = {
    billNo,
    customerName,
    phone,
    vehicleNumber,
    items: itemsSnapshot,
    subtotal: totals.subtotal,
    discount: totals.discount,
    gstEnabled: totals.gstEnabled,
    gstAmount: totals.gstAmount,
    cgstAmount: totals.cgstAmount,
    sgstAmount: totals.sgstAmount,
    grandTotal: totals.grandTotal,
    paymentMode: state.posPaymentMode,
    khataSettled: state.posPaymentMode !== 'Pending/Khata',
    cashGiven: totals.cashGiven,
    changeReturned: totals.changeReturned,
    profit: totals.profit,
    linkedJobId: state.posLinkedJobId || '',
    timestamp: Date.now()
  };

  const { payload } = syncPushWithId('bills', billData);
  state.bills[payload.id] = payload;
  state.lastBill = payload;

  if (state.posLinkedJobId && state.washJobs[state.posLinkedJobId]) {
    state.washJobs[state.posLinkedJobId].billed = true;
    syncUpdate(`washJobs/${state.posLinkedJobId}`, { billed: true });
    state.posLinkedJobId = '';
  }

  itemsSnapshot.forEach((line) => {
    if (line.kind === 'part' && state.inventory[line.id]) {
      const item = state.inventory[line.id];
      const openingStock = Math.max(0, safeNum(item.stockQty, 0));
      const qtySold = Math.max(1, safeNum(line.qty, 1));
      const closingStock = Math.max(0, openingStock - qtySold);
      item.stockQty = closingStock;
      syncUpdate(`inventory/${line.id}`, { stockQty: closingStock });

      const logRes = syncPushWithId('stockLogs', {
        itemId: line.id,
        itemName: item.name,
        type: 'SALE',
        qtyDelta: -qtySold,
        openingStock,
        closingStock,
        unitCost: safeNum(item.costingPrice, 0),
        supplier: '',
        invoiceRef: billNo,
        reason: 'POS Sale',
        note: `POS Bill ${billNo}`,
        timestamp: Date.now()
      });
      state.stockLogs[logRes.id] = logRes.payload;
    }
  });

  state.posCart = [];
  if (document.getElementById('pos-cust-name')) document.getElementById('pos-cust-name').value = '';
  if (document.getElementById('pos-cust-phone')) document.getElementById('pos-cust-phone').value = '';
  if (document.getElementById('pos-cust-reg')) document.getElementById('pos-cust-reg').value = '';
  if (document.getElementById('pos-discount-val')) document.getElementById('pos-discount-val').value = '0';
  if (document.getElementById('pos-cash-given')) document.getElementById('pos-cash-given').value = '';

  renderPosCart();
  renderPosCatalog();
  renderBillsHistory();
  renderStockSection();
  renderWashJobs();
  recordAudit('POS_BILL_SAVED', 'POS_BILL', `${billNo} billed to ${customerName} (${formatINR(payload.grandTotal)} via ${payload.paymentMode})`);

  document.getElementById('pos-last-wa-btn')?.classList.remove('hidden');
  if (printAfterSave) {
    mountReceiptInto(document.getElementById('print-stage'), payload, state.posPrintFormat);
    window.print();
  }

  showToast(`Saved ${billNo} (${formatINR(payload.grandTotal)})`, 'success');
}

function sendWhatsAppBill(bill) {
  const vpa = state.settings.upiId || SHOP_INFO.upiId;
  const upiLink = buildUpiUri({ vpa, name: state.settings.shopName, amount: bill.grandTotal, note: bill.billNo });
  const cgst = bill.cgstAmount !== undefined ? bill.cgstAmount : Math.round((safeNum(bill.gstAmount, 0) / 2) * 100) / 100;
  const sgst = bill.sgstAmount !== undefined ? bill.sgstAmount : Math.round((safeNum(bill.gstAmount, 0) - cgst) * 100) / 100;
  const msg = [
    `*Pushpa Car Gallery - Invoice ${bill.billNo}*`,
    `Customer: ${bill.customerName || 'Guest'}${bill.vehicleNumber ? ` | Vehicle: ${bill.vehicleNumber}` : ''}`,
    `Date: ${formatDateTime(bill.timestamp)}`,
    '--------------------------------',
    ...(bill.items || []).map((i) => `${i.name} x${i.qty} = ${formatINR(getLineGross(i))}`),
    '--------------------------------',
    bill.discount > 0 ? `Discount: -${formatINR(bill.discount)}` : '',
    bill.gstEnabled ? `CGST (9%): ${formatINRDecimal(cgst)} | SGST (9%): ${formatINRDecimal(sgst)}` : '',
    `*Grand Total: ${formatINR(bill.grandTotal)}* (${bill.paymentMode})`,
    `Pay via UPI (${vpa}): ${upiLink}`,
    '',
    `Rate us on Google in 1 tap: ${getGoogleReviewUrl()}`
  ]
    .filter((l) => l !== '')
    .join('\n');

  window.open(buildWhatsAppUrl(bill.phone || state.settings.phone, msg), '_blank', 'noopener,noreferrer');
}

// ---------------- ANALYTICS DASHBOARD ----------------
function getPeriodCutoff(period) {
  const now = new Date();
  if (period === 'today') {
    now.setHours(0, 0, 0, 0);
    return now.getTime();
  }
  if (period === '7d') return Date.now() - 7 * 86400000;
  if (period === '30d') return Date.now() - 30 * 86400000;
  return 0;
}

function computeRollup(cutoffMs) {
  const bills = Object.values(state.bills || {}).filter((b) => b && !b.voided && safeNum(b.timestamp, 0) >= cutoffMs);
  const gross = bills.reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
  const profit = bills.reduce((s, b) => s + safeNum(b.profit, 0), 0);
  const cash = bills.filter((b) => b.paymentMode === 'Cash').reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
  const upi = bills.filter((b) => b.paymentMode === 'UPI').reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
  const card = bills.filter((b) => b.paymentMode === 'Card').reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
  const split = bills.filter((b) => b.paymentMode === 'Split').reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
  const khata = bills.filter((b) => b.paymentMode === 'Pending/Khata' && !b.khataSettled).reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
  const partsSold = bills.reduce(
    (s, b) => s + (b.items || []).filter((i) => i.kind === 'part').reduce((q, i) => q + safeNum(i.qty, 1), 0),
    0
  );
  const expensesList = Object.values(state.expenses || {}).filter((ex) => ex && safeNum(ex.timestamp, 0) >= cutoffMs);
  const expensesTotal = expensesList.reduce((s, ex) => s + safeNum(ex.amount, 0), 0);
  const netProfit = profit - expensesTotal;
  const avgBill = safeDiv(gross, bills.length, 0);
  return { count: bills.length, gross, profit, expensesTotal, netProfit, cash, upi, card, split, khata, partsSold, avgBill };
}

function renderAnalytics() {
  document.querySelectorAll('.ana-period-btn').forEach((btn) => {
    const active = btn.dataset.period === state.anaPeriod;
    btn.className = active
      ? 'ana-period-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white'
      : 'ana-period-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600';
  });

  const cutoff = getPeriodCutoff(state.anaPeriod);
  const stats = computeRollup(cutoff);
  const washJobsCount = Object.values(state.washJobs || {}).filter((j) => j && safeNum(j.startedAt, 0) >= cutoff).length;
  const bookingsCount = Object.values(state.bookings || {}).filter((b) => b && safeNum(b.createdAt, 0) >= cutoff).length;

  const kpis = [
    { label: 'Total Gross Revenue', value: formatINR(stats.gross), sub: `${stats.count} invoices`, accent: 'text-amber-700' },
    { label: 'Bills Served', value: String(stats.count), sub: `Avg ${formatINR(stats.avgBill)}`, accent: 'text-slate-900' },
    { label: 'Wash Jobs & Bookings', value: String(Math.max(washJobsCount, bookingsCount)), sub: `${washJobsCount} Bay Jobs | ${bookingsCount} Slots`, accent: 'text-amber-700' },
    { label: 'Parts Sold', value: String(stats.partsSold), sub: 'Units billed', accent: 'text-emerald-700' },
    { label: 'Cash / UPI / Card', value: `${formatINR(stats.cash)}`, sub: `UPI ${formatINR(stats.upi)} | Card ${formatINR(stats.card)}`, accent: 'text-slate-900' },
    { label: 'Est. Net Profit', value: formatINR(stats.netProfit), sub: `Gross ${formatINR(stats.profit)} | Exp ${formatINR(stats.expensesTotal)}`, accent: stats.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700' }
  ];

  const kpiGrid = document.getElementById('ana-kpi-grid');
  if (kpiGrid) {
    kpiGrid.innerHTML = kpis
      .map(
        (k) => `
      <div class="pos-surface rounded-2xl p-4">
        <p class="text-xs font-semibold text-slate-500">${esc(k.label)}</p>
        <p class="mt-1.5 font-display text-3xl font-bold tabular-nums ${k.accent}">${esc(k.value)}</p>
        <p class="mt-1 text-xs text-slate-500 tabular-nums">${esc(k.sub)}</p>
      </div>`
      )
      .join('');
  }

  const rollupToday = computeRollup(getPeriodCutoff('today'));
  const rollup7 = computeRollup(getPeriodCutoff('7d'));
  const rollup30 = computeRollup(getPeriodCutoff('30d'));
  const rollupStrip = document.getElementById('ana-rollup-strip');
  if (rollupStrip) {
    const cards = [
      { title: 'Today Performance', data: rollupToday },
      { title: 'Last 7 Days Rollup', data: rollup7 },
      { title: 'Last 30 Days Rollup', data: rollup30 }
    ];
    rollupStrip.innerHTML = cards
      .map(
        (c) => `
      <div class="pos-navy-surface rounded-2xl p-5">
        <p class="text-xs font-semibold text-amber-400">${esc(c.title)}</p>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="font-display text-3xl font-bold text-white tabular-nums">${esc(formatINR(c.data.gross))}</span>
          <span class="text-xs text-emerald-300 font-semibold tabular-nums">Profit ${esc(formatINR(c.data.profit))}</span>
        </div>
        <p class="mt-2 text-xs text-slate-300 tabular-nums">${c.data.count} Bills | Avg ${esc(formatINR(c.data.avgBill))} | ${c.data.partsSold} Parts</p>
      </div>`
      )
      .join('');
  }

  if (typeof window.Chart !== 'function') return;

  const activeBills = Object.values(state.bills || {}).filter((b) => b && !b.voided && safeNum(b.timestamp, 0) >= cutoff);

  const byDay = {};
  activeBills.forEach((b) => {
    const key = getTodayDateKey(new Date(b.timestamp));
    if (!byDay[key]) byDay[key] = { rev: 0, profit: 0 };
    byDay[key].rev += safeNum(b.grandTotal, 0);
    byDay[key].profit += safeNum(b.profit, 0);
  });
  const dayKeys = Object.keys(byDay).sort();
  if (state.charts.rev) state.charts.rev.destroy();
  const ctxRev = document.getElementById('chart-revenue-profit');
  if (ctxRev) {
    state.charts.rev = new window.Chart(ctxRev, {
      type: 'bar',
      data: {
        labels: dayKeys.length ? dayKeys : [getTodayDateKey()],
        datasets: [
          { label: 'Gross Revenue (₹)', data: dayKeys.length ? dayKeys.map((k) => byDay[k].rev) : [0], backgroundColor: '#0F172A', borderRadius: 6 },
          { label: 'Est. Profit (₹)', data: dayKeys.length ? dayKeys.map((k) => byDay[k].profit) : [0], backgroundColor: '#D97706', borderRadius: 6 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  const payTotals = { Cash: 0, UPI: 0, Card: 0, Split: 0, 'Pending/Khata': 0 };
  activeBills.forEach((b) => {
    const m = payTotals[b.paymentMode] !== undefined ? b.paymentMode : 'Cash';
    payTotals[m] += safeNum(b.grandTotal, 0);
  });
  if (state.charts.pay) state.charts.pay.destroy();
  const ctxPay = document.getElementById('chart-payment-split');
  if (ctxPay) {
    state.charts.pay = new window.Chart(ctxPay, {
      type: 'doughnut',
      data: {
        labels: ['Cash', 'UPI', 'Card', 'Split', 'Pending/Khata'],
        datasets: [
          {
            data: [payTotals.Cash, payTotals.UPI, payTotals.Card, payTotals.Split, payTotals['Pending/Khata']],
            backgroundColor: ['#047857', '#D97706', '#2563EB', '#0F172A', '#B91C1C']
          }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  const itemSales = {};
  activeBills.forEach((b) => {
    (b.items || []).forEach((it) => {
      itemSales[it.name] = (itemSales[it.name] || 0) + safeNum(it.unitPrice, 0) * safeNum(it.qty, 1);
    });
  });
  const topEntries = Object.entries(itemSales).sort((a, b) => b[1] - a[1]).slice(0, 7);

  if (state.charts.top) state.charts.top.destroy();
  const ctxTop = document.getElementById('chart-top-sellers');
  if (ctxTop) {
    state.charts.top = new window.Chart(ctxTop, {
      type: 'bar',
      data: {
        labels: topEntries.length ? topEntries.map((e) => e[0]) : ['No Sales Recorded Yet'],
        datasets: [{ label: 'Revenue (₹)', data: topEntries.length ? topEntries.map((e) => e[1]) : [0], backgroundColor: '#047857', borderRadius: 6 }]
      },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false }
    });
  }
}

// ---------------- LIVE SERVICE BAYS / ACTIVE WASH JOBS ----------------
function getPublicTrackUrl(vehicleOrCode) {
  try {
    const url = new URL('index.html', window.location.href);
    url.searchParams.set('track', String(vehicleOrCode || '').trim());
    url.hash = 'tracker';
    return url.toString();
  } catch {
    return `index.html?track=${encodeURIComponent(String(vehicleOrCode || '').trim())}#tracker`;
  }
}

function getJobTiming(job) {
  const startMs = safeNum(job.startedAt, Date.now());
  const totalEstMs = Math.max(1, safeNum(job.estMins, 45)) * 60000;
  const elapsedMs = Math.max(0, Date.now() - startMs);
  const remainingMs = Math.max(0, totalEstMs - elapsedMs);
  const status = normalizeWashStage(job.status);
  const done = status === 'Ready for Pickup' || status === 'Delivered';
  const remainingLabel =
    status === 'Delivered'
      ? 'Delivered'
      : status === 'Ready for Pickup'
        ? 'Ready for Pickup!'
        : remainingMs > 0
          ? `${Math.ceil(remainingMs / 60000)}m left (${formatDurationMMSS(remainingMs)})`
          : 'Overtime / QC';
  return {
    elapsedLabel: formatDurationMMSS(elapsedMs),
    remainingLabel,
    overdue: !done && remainingMs === 0,
    done
  };
}

function renderWashJobs() {
  renderPosImportJobsDropdown();
  const allJobs = Object.values(state.washJobs || {}).filter(Boolean);
  const activeCount = allJobs.filter((j) => {
    const st = normalizeWashStage(j.status);
    return st !== 'Delivered';
  }).length;

  const badge = document.getElementById('active-bays-badge');
  if (badge) badge.textContent = String(activeCount);

  document.querySelectorAll('.bay-filter-btn').forEach((btn) => {
    const active = btn.dataset.bayFilter === state.bayFilter;
    btn.className = active
      ? 'bay-filter-btn px-3 py-1.5 rounded-lg font-semibold bg-slate-900 text-white'
      : 'bay-filter-btn px-3 py-1.5 rounded-lg font-semibold text-slate-600';
  });

  const kpiStrip = document.getElementById('bays-kpi-strip');
  if (kpiStrip) {
    const queued = allJobs.filter((j) => normalizeWashStage(j.status) === 'Queued').length;
    const inProg = allJobs.filter((j) => {
      const s = normalizeWashStage(j.status);
      return s === 'Foam Wash / Service In Progress' || s === 'Drying & Detailing' || s === 'Quality Check';
    }).length;
    const ready = allJobs.filter((j) => normalizeWashStage(j.status) === 'Ready for Pickup').length;
    const delivered = allJobs.filter((j) => normalizeWashStage(j.status) === 'Delivered').length;
    const cards = [
      { label: 'Queued', val: queued, cls: 'text-slate-900' },
      { label: 'In Bay / Detailing / QC', val: inProg, cls: 'text-amber-700' },
      { label: 'Ready for Pickup', val: ready, cls: 'text-emerald-700' },
      { label: 'Delivered', val: delivered, cls: 'text-slate-500' }
    ];
    kpiStrip.innerHTML = cards
      .map(
        (c) => `
      <div class="pos-surface rounded-2xl p-3.5">
        <p class="text-xs font-semibold text-slate-500">${esc(c.label)}</p>
        <p class="mt-1 font-display text-2xl font-bold tabular-nums ${c.cls}">${esc(c.val)}</p>
      </div>`
      )
      .join('');
  }

  const grid = document.getElementById('admin-wash-jobs-grid');
  if (!grid) return;

  const bayQ = state.baySearch.trim().toLowerCase();
  const filtered = allJobs
    .filter((j) => {
      const st = normalizeWashStage(j.status);
      if (state.bayFilter === 'active' && st === 'Delivered') return false;
      if (state.bayFilter !== 'active' && state.bayFilter !== 'all' && st !== state.bayFilter) return false;
      if (!bayQ) return true;
      return `${j.vehicleNumber} ${j.carModel} ${j.customerName} ${j.phone} ${j.jobCode} ${j.bookingCode} ${j.serviceName}`
        .toLowerCase()
        .includes(bayQ);
    })
    .sort((a, b) => safeNum(b.startedAt, 0) - safeNum(a.startedAt, 0));

  if (filtered.length === 0) {
    grid.innerHTML =
      '<div class="col-span-full pos-surface rounded-2xl p-8 text-center text-xs text-slate-500">No wash or detailing jobs in this view. Click "+ Log Car In Bay" to start tracking a car!</div>';
    return;
  }

  grid.innerHTML = filtered
    .map((j) => {
      const st = normalizeWashStage(j.status);
      const stageIdx = Math.max(0, WASH_STAGES.indexOf(st));
      const nextStage = stageIdx < WASH_STAGES.length - 1 ? WASH_STAGES[stageIdx + 1] : null;
      const timing = getJobTiming(j);
      const trackUrl = getPublicTrackUrl(j.vehicleNumber || j.jobCode);
      const waMsg = [
        `Hello ${j.customerName || 'Valued Guest'}! Live update from *Pushpa Car Gallery*:`,
        `Vehicle: ${j.vehicleNumber}${j.carModel ? ` (${j.carModel})` : ''}`,
        `Service: ${j.serviceName} (${j.bay || 'Bay 1'})`,
        `Current Status: *${st}*`,
        `Est. Time: ${timing.remainingLabel}`,
        `Track live status here: ${trackUrl}`
      ].join('\n');

      return `
        <article class="pos-surface rounded-2xl p-4 space-y-3" data-admin-job-card="${esc(j.id)}">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-bold">${esc(j.bay || 'Bay 1')}</span>
                <span class="text-xs font-bold text-amber-700">${esc(j.jobCode || j.bookingCode || 'JOB')}</span>
                ${j.billed ? '<span class="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">Billed</span>' : ''}
              </div>
              <h4 class="mt-1 font-display text-2xl font-bold text-slate-900">${esc(j.vehicleNumber)} ${j.carModel ? `• ${esc(j.carModel)}` : ''}</h4>
              <p class="text-xs text-slate-600">${esc(j.customerName)} (${esc(j.phone || '-')}) • ${esc(j.serviceName)} • <strong class="text-slate-900">${esc(formatINR(j.totalEstimate))}</strong></p>
            </div>
            <span class="px-2.5 py-1 rounded-full text-[11px] font-bold ${
              st === 'Delivered'
                ? 'bg-slate-200 text-slate-700'
                : st === 'Ready for Pickup'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
            }">${esc(st)}</span>
          </div>

          <div class="grid grid-cols-3 gap-2 text-xs bg-slate-50 border border-slate-200 rounded-xl p-2.5">
            <div>
              <span class="text-[10px] text-slate-500 block">Started</span>
              <strong class="text-slate-800 tabular-nums">${esc(new Date(j.startedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }))}</strong>
            </div>
            <div>
              <span class="text-[10px] text-slate-500 block">Elapsed</span>
              <strong class="text-slate-900 tabular-nums" data-adm-job-elapsed="${esc(j.id)}">${esc(timing.elapsedLabel)}</strong>
            </div>
            <div>
              <span class="text-[10px] text-slate-500 block">Remaining (${esc(j.estMins)}m)</span>
              <strong class="tabular-nums ${timing.overdue ? 'text-red-700' : timing.done ? 'text-emerald-700' : 'text-amber-700'}" data-adm-job-rem="${esc(j.id)}">${esc(timing.remainingLabel)}</strong>
            </div>
          </div>

          <!-- 6-Stage One-Tap Stepper -->
          <div class="grid grid-cols-3 sm:grid-cols-6 gap-1">
            ${WASH_STAGES.map((stage, idx) => {
              const isCur = idx === stageIdx;
              const isDone = idx < stageIdx;
              return `<button type="button" data-job-set-stage="${esc(j.id)}::${esc(stage)}" class="px-1.5 py-1.5 rounded-lg border text-[10px] font-semibold leading-tight text-center transition-colors ${
                isCur
                  ? 'bg-slate-900 text-white border-slate-900'
                  : isDone
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:border-amber-500'
              }">${esc(stage.split(' / ')[0])}</button>`;
            }).join('')}
          </div>

          <div class="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200 text-xs">
            ${
              nextStage
                ? `<button type="button" data-job-set-stage="${esc(j.id)}::${esc(nextStage)}" class="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-bold hover:bg-emerald-800">Next: ${esc(nextStage.split(' / ')[0])}</button>`
                : ''
            }
            <button type="button" data-job-extend="${esc(j.id)}:10" class="px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold hover:bg-slate-100">+10m</button>
            <button type="button" data-job-extend="${esc(j.id)}:15" class="px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold hover:bg-slate-100">+15m</button>
            <button type="button" data-job-extend="${esc(j.id)}:30" class="px-2 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold hover:bg-slate-100">+30m</button>
            <a href="${esc(buildWhatsAppUrl(j.phone, waMsg))}" target="_blank" rel="noopener" class="px-2.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-800 font-bold hover:bg-emerald-100">Notify WhatsApp</a>
            <button type="button" data-job-pos="${esc(j.id)}" class="px-2.5 py-1.5 rounded-xl bg-amber-100 text-amber-900 font-bold hover:bg-amber-200">Send to POS</button>
            <button type="button" data-job-del="${esc(j.id)}" class="ml-auto text-red-700 font-semibold hover:underline">Delete</button>
          </div>
        </article>
      `;
    })
    .join('');
}

function refreshAdminWashJobTimers() {
  if (state.activeTab !== 'bays') return;
  document.querySelectorAll('[data-admin-job-card]').forEach((card) => {
    const id = card.getAttribute('data-admin-job-card');
    const j = state.washJobs?.[id];
    if (!j) return;
    const timing = getJobTiming(j);
    const elEl = card.querySelector(`[data-adm-job-elapsed="${CSS.escape(id)}"]`);
    const remEl = card.querySelector(`[data-adm-job-rem="${CSS.escape(id)}"]`);
    if (elEl) elEl.textContent = timing.elapsedLabel;
    if (remEl) {
      remEl.textContent = timing.remainingLabel;
      remEl.className = `tabular-nums ${timing.overdue ? 'text-red-700' : timing.done ? 'text-emerald-700' : 'text-amber-700'}`;
    }
  });
}

function buildStageStepperHtml(dataAttr, itemId, currentStage) {
  const normalized = normalizeWashStage(currentStage);
  const stageIdx = Math.max(0, WASH_STAGES.indexOf(normalized));
  return `
    <div class="grid grid-cols-3 sm:grid-cols-6 gap-1">
      ${WASH_STAGES.map((stage, idx) => {
        const isCur = idx === stageIdx;
        const isDone = idx < stageIdx;
        return `<button type="button" ${dataAttr}="${esc(itemId)}::${esc(stage)}" class="px-1.5 py-1.5 rounded-lg border text-[10px] font-semibold leading-tight text-center transition-colors ${
          isCur
            ? 'bg-slate-900 text-white border-slate-900'
            : isDone
              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
              : 'bg-white text-slate-600 border-slate-200 hover:border-amber-500'
        }">${esc(stage.split(' / ')[0])}</button>`;
      }).join('')}
    </div>
  `;
}

// ---------------- BOOKINGS, SLOT LOCKS & PARTS ORDERS ----------------
function renderBookingsAndOrders() {
  document.querySelectorAll('.bkg-filter-btn').forEach((btn) => {
    const active = btn.dataset.bkgFilter === state.bkgFilter;
    btn.className = active
      ? 'bkg-filter-btn px-2.5 py-1 rounded-lg font-semibold bg-slate-900 text-white'
      : 'bkg-filter-btn px-2.5 py-1 rounded-lg font-semibold text-slate-600';
  });

  const allBookings = Object.values(state.bookings || {}).sort((a, b) => safeNum(b.createdAt, 0) - safeNum(a.createdAt, 0));
  const bq = state.bkgSearch.trim().toLowerCase();
  const bookings = allBookings.filter((b) => {
    if (!b) return false;
    const st = normalizeWashStage(b.status);
    const isDone = st === 'Ready for Pickup' || st === 'Delivered';
    if (state.bkgFilter === 'active' && isDone) return false;
    if (state.bkgFilter === 'done' && !isDone) return false;
    if (!bq) return true;
    return `${b.bookingCode} ${b.customerName} ${b.phone} ${b.vehicleNumber} ${b.vehicleModel} ${(b.serviceNames || []).join(' ')}`
      .toLowerCase()
      .includes(bq);
  });
  const orders = Object.values(state.orders || {}).sort((a, b) => safeNum(b.createdAt, 0) - safeNum(a.createdAt, 0));

  const pendingBadge = document.getElementById('pending-badge');
  const openCount =
    allBookings.filter((b) => normalizeWashStage(b.status) !== 'Ready for Pickup' && normalizeWashStage(b.status) !== 'Delivered').length +
    orders.filter((o) => o && o.status !== 'Completed' && o.status !== 'Cancelled').length;
  if (pendingBadge) pendingBadge.textContent = String(openCount);

  const bList = document.getElementById('admin-bookings-list');
  if (bList) {
    bList.innerHTML = bookings.length
      ? bookings
          .map((b) => {
            const st = normalizeWashStage(b.status);
            const idx = Math.max(0, WASH_STAGES.indexOf(st));
            const nextStage = idx < WASH_STAGES.length - 1 ? WASH_STAGES[idx + 1] : null;
            return `
              <div class="pos-surface rounded-2xl p-4 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span class="text-xs font-bold text-amber-700">${esc(b.bookingCode)} | ${esc(b.date)} ${esc(b.timeSlot)}</span>
                    <h4 class="font-display text-2xl font-bold text-slate-900">${esc(b.customerName)} (${esc(b.vehicleNumber)})</h4>
                    <p class="text-xs text-slate-600">${esc(b.phone)} | ${esc(b.vehicleType)} | ${esc((b.serviceNames || []).join(', '))}</p>
                  </div>
                  <span class="px-3 py-1 rounded-full ${
                    st === 'Delivered' ? 'bg-slate-200 text-slate-700' : st === 'Ready for Pickup' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-900 text-white'
                  } text-xs font-bold">${esc(st)}</span>
                </div>
                ${buildStageStepperHtml('data-bkg-stage', b.id, st)}
                <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 text-xs">
                  <button type="button" data-bkg-start-job="${esc(b.id)}" class="px-3 py-1.5 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800">Start Bay Job</button>
                  ${
                    nextStage
                      ? `<button type="button" data-bkg-stage="${esc(b.id)}::${esc(nextStage)}" class="px-3 py-1.5 rounded-xl bg-emerald-700 text-white font-bold">Next: ${esc(nextStage.split(' / ')[0])}</button>`
                      : '<span class="font-semibold text-emerald-700">Completed</span>'
                  }
                  <button type="button" data-bkg-pos="${esc(b.id)}" class="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 font-bold">Convert to POS Bill</button>
                  <a href="${esc(buildWhatsAppUrl(b.phone, `Hello ${b.customerName}, your Pushpa Car Gallery booking ${b.bookingCode} (${b.vehicleNumber}) status is now: ${st}.\nTrack live: ${getPublicTrackUrl(b.vehicleNumber || b.bookingCode)}`))}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-xl border border-slate-300 font-semibold">WhatsApp</a>
                  <button type="button" data-bkg-del="${esc(b.id)}" class="ml-auto text-red-700 font-bold hover:underline">Delete</button>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="pos-surface rounded-2xl p-6 text-center text-xs text-slate-500">No bookings match this filter.</div>';
  }

  const lockGrid = document.getElementById('admin-slot-locks-grid');
  if (lockGrid) {
    lockGrid.innerHTML = TIME_SLOTS.map((slot) => {
      const blocked = Boolean(state.slotLocks?.[state.lockDate]?.[slot.key]?.blocked);
      return `
        <button type="button" data-toggle-lock="${esc(slot.key)}" class="p-2 rounded-xl border text-xs font-semibold transition-colors ${
          blocked
            ? 'bg-red-700 text-white border-red-700'
            : 'bg-white text-slate-900 border-slate-300 hover:border-amber-500'
        }">
          ${esc(slot.label)}<span class="block text-[10px] opacity-85">${blocked ? 'Blocked' : 'Open'}</span>
        </button>
      `;
    }).join('');
  }

  const oList = document.getElementById('admin-orders-list');
  if (oList) {
    oList.innerHTML = orders.length
      ? orders
          .map(
            (o) => `
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
            <div class="flex items-center justify-between gap-2">
              <strong class="text-amber-700">${esc(o.orderCode)}</strong>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${
                o.status === 'Completed' ? 'bg-emerald-100 text-emerald-800' : o.status === 'Ready for Pickup' ? 'bg-amber-100 text-amber-900' : 'bg-slate-200 text-slate-700'
              }">${esc(o.status || 'Pending Confirmation')}</span>
              <span class="font-bold text-emerald-700 tabular-nums">${esc(formatINR(o.grandTotal))}</span>
            </div>
            <p class="font-bold text-slate-900">${esc(o.customerName)} (${esc(o.phone)})</p>
            <p class="text-slate-600">${esc((o.items || []).map((i) => `${i.name} x${i.qty}`).join(', '))}</p>
            <div class="flex flex-wrap items-center gap-1.5 pt-1">
              <select data-order-status="${esc(o.id)}" aria-label="Order Status" class="px-2 py-1 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold">
                ${['Pending Confirmation', 'Packing', 'Ready for Pickup', 'Completed', 'Cancelled']
                  .map((stOpt) => `<option value="${esc(stOpt)}" ${(o.status || 'Pending Confirmation') === stOpt ? 'selected' : ''}>${esc(stOpt)}</option>`)
                  .join('')}
              </select>
              <button type="button" data-order-pos="${esc(o.id)}" class="px-2.5 py-1 rounded-lg bg-slate-900 text-white font-semibold">Load POS</button>
              <a href="${esc(buildWhatsAppUrl(o.phone, `Hello ${o.customerName}, your Pushpa Car Gallery order ${o.orderCode} status is: ${o.status || 'Pending Confirmation'}.`))}" target="_blank" rel="noopener" class="px-2 py-1 rounded-lg border border-slate-300 bg-white font-semibold">WA</a>
              <button type="button" data-order-del="${esc(o.id)}" class="ml-auto text-red-700 font-bold hover:underline">Delete</button>
            </div>
          </div>`
          )
          .join('')
      : '<p class="text-xs text-slate-500">No incoming spare parts orders yet.</p>';
  }
}

// ---------------- SITE MEDIA + LIVE CATALOG & INLINE RATES/IMAGES ----------------
function renderSiteMediaEditor() {
  const grid = document.getElementById('site-media-editor-grid');
  if (!grid) return;
  const m = state.siteMedia || DEFAULT_SITE_MEDIA;

  const slots = [
    { key: 'logo', label: 'Studio Logo', val: m.logo || 'pushpacarlogo.jpg', fallback: 'pushpacarlogo.jpg', isVideo: false },
    { key: 'heroPoster', label: 'Hero Poster / Banner', val: m.heroPoster || 'assets/service-ceramic.jpg', fallback: 'assets/service-ceramic.jpg', isVideo: false },
    { key: 'craft1Image', label: 'Craft Card 1 Image', val: m.craft1Image || 'assets/service-ceramic.jpg', fallback: 'assets/service-ceramic.jpg', isVideo: false },
    { key: 'craft2Image', label: 'Craft Card 2 Image', val: m.craft2Image || 'assets/service-ppf.jpg', fallback: 'assets/service-ppf.jpg', isVideo: false }
  ];

  grid.innerHTML =
    slots
      .map(
        (sl) => `
      <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
        <p class="font-bold text-slate-900">${esc(sl.label)}</p>
        <div class="relative h-28 rounded-lg overflow-hidden bg-slate-200 border border-slate-200">
          <img id="media-prev-${esc(sl.key)}" src="${esc(sanitizeUrl(sl.val, sl.fallback))}" alt="${esc(sl.label)}" data-fallback-img="pushpacarlogo.jpg" class="w-full h-full object-cover" />
        </div>
        <input type="text" data-site-media-input="${esc(sl.key)}" value="${esc(sl.val)}" placeholder="Image path or URL" class="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs" />
        <label class="block w-full text-center py-1.5 px-2.5 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer hover:bg-slate-800">
          Upload New Photo
          <input type="file" accept="image/*" data-site-media-upload="${esc(sl.key)}" class="hidden" />
        </label>
      </div>`
      )
      .join('') +
    `
      <div class="sm:col-span-2 lg:col-span-4 grid sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 text-xs">
        <div>
          <label class="font-semibold text-slate-600 block mb-1">Hero Background Video (.mp4) or Leave Blank to Show Poster Image</label>
          <input type="text" data-site-media-input="heroVideo" value="${esc(m.heroVideo || '')}" placeholder="Man_washing_sports_car_a06be916_1080p.mp4" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white" />
        </div>
        <div>
          <label class="font-semibold text-slate-600 block mb-1">Craft Card 1 Title</label>
          <input type="text" data-site-media-input="craft1Title" value="${esc(m.craft1Title || 'Warm-Lit Coating Bays')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white" />
        </div>
        <div>
          <label class="font-semibold text-slate-600 block mb-1">Craft Card 2 Title</label>
          <input type="text" data-site-media-input="craft2Title" value="${esc(m.craft2Title || 'Lounge Hospitality')}" class="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white" />
        </div>
      </div>
    `;
}

function renderOffersManager() {
  const grid = document.getElementById('offers-manager-grid');
  if (!grid) return;
  const rows = Object.values(state.offers || {}).filter(Boolean);
  if (rows.length === 0) {
    grid.innerHTML =
      '<div class="col-span-full p-5 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">No active promo offers yet. Click "+ New Offer / Promo" to launch a percentage, flat ₹, or combo deal.</div>';
    return;
  }
  grid.innerHTML = rows
    .map((o) => {
      const liveNow = isOfferActiveToday(o);
      const badge =
        o.offerType === 'pct'
          ? `${Math.min(100, Math.round(safeNum(o.value, 0)))}% OFF`
          : o.offerType === 'combo'
            ? `COMBO ${formatINR(o.comboPrice)}`
            : `FLAT ${formatINR(o.value)} OFF`;
      return `
        <div class="p-3.5 rounded-xl bg-slate-50 border ${liveNow ? 'border-amber-300' : 'border-slate-200'} space-y-2 text-xs">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">${esc(badge)}</span>
            <button type="button" data-toggle-offer="${esc(o.id)}" class="px-2 py-0.5 rounded font-semibold ${o.active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${o.active !== false ? 'Active' : 'Paused'}</button>
          </div>
          <p class="font-bold text-slate-900">${esc(o.title)}</p>
          <p class="text-[11px] text-slate-500">Scope: ${esc(o.scope || 'all')}${o.targetValue ? ` (${esc(o.targetValue)})` : ''}</p>
          <p class="text-[11px] text-slate-500">${o.startDate || o.endDate ? `${esc(o.startDate || 'Now')} → ${esc(o.endDate || 'Ongoing')}` : 'Always On'}</p>
          <div class="pt-1 flex justify-end gap-3 border-t border-slate-200">
            <button type="button" data-edit-offer="${esc(o.id)}" class="font-semibold text-amber-700 hover:underline">Edit</button>
            <button type="button" data-del-offer="${esc(o.id)}" class="font-semibold text-red-700 hover:underline">Delete</button>
          </div>
        </div>`;
    })
    .join('');
}

function renderCatalogTables() {
  renderSiteMediaEditor();
  renderOffersManager();

  const srvTable = document.getElementById('catalog-services-table');
  if (srvTable) {
    const rows = Object.values(state.services || {});
    srvTable.innerHTML = `
      <table class="w-full text-xs text-left border-collapse">
        <thead>
          <tr class="border-b border-slate-200 text-slate-600">
            <th class="py-2 pr-3">Photo &amp; Service</th>
            <th class="py-2 px-2">Hatch (₹)</th>
            <th class="py-2 px-2">Sedan (₹)</th>
            <th class="py-2 px-2">SUV (₹)</th>
            <th class="py-2 px-2">Luxury (₹)</th>
            <th class="py-2 px-2">Offer</th>
            <th class="py-2 px-2">Active</th>
            <th class="py-2 pl-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (s) => `
            <tr class="border-b border-slate-100">
              <td class="py-2.5 pr-3">
                <div class="flex items-center gap-2.5">
                  <img src="${esc(sanitizeUrl(s.image, 'assets/service-ceramic.jpg'))}" alt="${esc(s.name)}" data-fallback-img="pushpacarlogo.jpg" class="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0" />
                  <div class="min-w-0">
                    <span class="font-bold text-slate-900 block">${esc(s.name)}</span>
                    <span class="text-[11px] text-slate-500">${esc(s.category)}</span>
                    <label class="inline-block ml-2 text-[11px] font-semibold text-amber-700 cursor-pointer hover:underline">
                      Change Photo
                      <input type="file" accept="image/*" data-quick-photo="services:${esc(s.id)}" class="hidden" />
                    </label>
                  </div>
                </div>
              </td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-srv-price="${esc(s.id)}:Hatchback" value="${esc(s.prices?.Hatchback ?? 0)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-srv-price="${esc(s.id)}:Sedan" value="${esc(s.prices?.Sedan ?? 0)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-srv-price="${esc(s.id)}:SUV" value="${esc(s.prices?.SUV ?? 0)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-srv-price="${esc(s.id)}:Luxury" value="${esc(s.prices?.Luxury ?? 0)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2">
                <div class="flex items-center gap-1">
                  <select data-inline-srv-disc-type="${esc(s.id)}" class="px-1.5 py-1 rounded border border-slate-300 bg-white text-[11px]">
                    <option value="none" ${(s.discountType || 'none') === 'none' ? 'selected' : ''}>None</option>
                    <option value="pct" ${s.discountType === 'pct' ? 'selected' : ''}>%</option>
                    <option value="flat" ${s.discountType === 'flat' ? 'selected' : ''}>₹</option>
                  </select>
                  <input type="number" min="0" data-inline-srv-disc-val="${esc(s.id)}" value="${esc(safeNum(s.discountValue, 0))}" class="w-14 px-1.5 py-1 rounded border border-slate-300 bg-white tabular-nums" />
                </div>
              </td>
              <td class="py-2.5 px-2">
                <button type="button" data-toggle-srv="${esc(s.id)}" class="px-2 py-0.5 rounded font-semibold ${s.active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${s.active !== false ? 'Live' : 'Hidden'}</button>
              </td>
              <td class="py-2.5 pl-2 text-right space-x-2 whitespace-nowrap">
                <button type="button" data-edit-srv="${esc(s.id)}" class="font-semibold text-amber-700 hover:underline">Edit</button>
                <button type="button" data-del-srv="${esc(s.id)}" class="font-semibold text-red-700 hover:underline">Delete</button>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;
  }

  const partTable = document.getElementById('catalog-parts-table');
  if (partTable) {
    const rows = Object.values(state.inventory || {});
    partTable.innerHTML = `
      <table class="w-full text-xs text-left border-collapse">
        <thead>
          <tr class="border-b border-slate-200 text-slate-600">
            <th class="py-2 pr-3">Photo, SKU/Barcode &amp; Part</th>
            <th class="py-2 px-2">Cost (₹)</th>
            <th class="py-2 px-2">Selling (₹)</th>
            <th class="py-2 px-2">MRP (₹)</th>
            <th class="py-2 px-2">Offer</th>
            <th class="py-2 px-2">Margin</th>
            <th class="py-2 px-2">Stock</th>
            <th class="py-2 px-2">Active</th>
            <th class="py-2 pl-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((p) => {
              const qty = Math.max(0, safeNum(p.stockQty, 0));
              const lowAt = Math.max(0, safeNum(p.lowStockThreshold, 3));
              const pricing = computeEffectiveOfferPrice(p.sellingPrice, p, 'part', state.offers);
              const marginPct = computeMarginPct(pricing.finalPrice, p.costingPrice);
              const stockBadge =
                qty <= 0
                  ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-red-100 text-red-800 text-[10px] font-bold">OUT</span>'
                  : qty <= lowAt
                    ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">LOW</span>'
                    : '';
              return `
            <tr class="border-b border-slate-100">
              <td class="py-2.5 pr-3">
                <div class="flex items-center gap-2.5">
                  <img src="${esc(sanitizeUrl(p.image, 'assets/part-spares.jpg'))}" alt="${esc(p.name)}" data-fallback-img="pushpacarlogo.jpg" class="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0" />
                  <div class="min-w-0">
                    <span class="font-bold text-slate-900 block">${esc(p.name)}${stockBadge}</span>
                    <span class="text-[11px] text-slate-500">${esc(p.sku)}${p.barcode ? ` / ${esc(p.barcode)}` : ''} | ${esc(p.category)}</span>
                    <label class="inline-block ml-2 text-[11px] font-semibold text-amber-700 cursor-pointer hover:underline">
                      Change Photo
                      <input type="file" accept="image/*" data-quick-photo="inventory:${esc(p.id)}" class="hidden" />
                    </label>
                  </div>
                </div>
              </td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:costingPrice" value="${esc(p.costingPrice)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:sellingPrice" value="${esc(p.sellingPrice)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:mrp" value="${esc(p.mrp)}" class="w-20 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2">
                <div class="flex items-center gap-1">
                  <select data-inline-part-disc-type="${esc(p.id)}" class="px-1.5 py-1 rounded border border-slate-300 bg-white text-[11px]">
                    <option value="none" ${(p.discountType || 'none') === 'none' ? 'selected' : ''}>None</option>
                    <option value="pct" ${p.discountType === 'pct' ? 'selected' : ''}>%</option>
                    <option value="flat" ${p.discountType === 'flat' ? 'selected' : ''}>₹</option>
                  </select>
                  <input type="number" min="0" data-inline-part="${esc(p.id)}:discountValue" value="${esc(safeNum(p.discountValue, 0))}" class="w-14 px-1.5 py-1 rounded border border-slate-300 bg-white tabular-nums" />
                </div>
              </td>
              <td class="py-2.5 px-2 font-semibold tabular-nums ${marginPct >= 15 ? 'text-emerald-700' : 'text-amber-700'}">${esc(marginPct.toFixed(1))}%</td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:stockQty" value="${esc(p.stockQty)}" class="w-16 px-2 py-1 rounded border border-slate-300 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2">
                <button type="button" data-toggle-part="${esc(p.id)}" class="px-2 py-0.5 rounded font-semibold ${p.active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${p.active !== false ? 'Live' : 'Hidden'}</button>
              </td>
              <td class="py-2.5 pl-2 text-right space-x-2 whitespace-nowrap">
                <button type="button" data-edit-part="${esc(p.id)}" class="font-semibold text-amber-700 hover:underline">Edit</button>
                <button type="button" data-del-part="${esc(p.id)}" class="font-semibold text-red-700 hover:underline">Delete</button>
              </td>
            </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    `;
  }
}

// ---------------- UNLIMITED REVIEW GENERATOR & GOOGLE FUNNEL ----------------
function populateReviewCustomerDropdown() {
  const sel = document.getElementById('rev-req-customer-select');
  if (!sel) return;
  const seen = new Map();
  Object.values(state.washJobs || {}).forEach((j) => {
    if (j && j.phone) seen.set(j.phone, { name: j.customerName || 'Guest', phone: j.phone, label: `${j.customerName || 'Guest'} (${j.vehicleNumber || j.phone})` });
  });
  Object.values(state.bills || {}).forEach((b) => {
    if (b && !b.voided && b.phone) seen.set(b.phone, { name: b.customerName || 'Guest', phone: b.phone, label: `${b.customerName || 'Guest'} (${b.billNo})` });
  });
  const current = sel.value;
  sel.innerHTML =
    '<option value="">Pick Recent Customer...</option>' +
    Array.from(seen.values())
      .map((c) => `<option value="${esc(c.name)}::${esc(c.phone)}">${esc(c.label)}</option>`)
      .join('');
  if (current) sel.value = current;
}

function buildGoogleStandeeHtml() {
  const shopName = state.settings.shopName || SHOP_INFO.name;
  const logoSrc = sanitizeUrl(state.siteMedia?.logo, 'pushpacarlogo.jpg');
  return `
    <div class="print-sheet-standee bg-white text-center" style="padding:24px; border:3px solid #b45309; border-radius:16px;">
      <img src="${esc(logoSrc)}" alt="Logo" style="width:76px; height:76px; margin:0 auto 12px; border-radius:14px; object-fit:cover;" />
      <h1 style="font-family:var(--font-display); font-size:32px; font-weight:700; margin:0; color:#0f172a;">${esc(shopName)}</h1>
      <p style="font-size:13px; color:#b45309; font-weight:700; margin:4px 0 18px;">Khammam Luxury Detailing &amp; Genuine Spares</p>
      <div style="font-size:28px; color:#d97706; letter-spacing:4px; margin-bottom:10px;">★★★★★</div>
      <h2 style="font-size:20px; font-weight:700; margin:0 0 8px; color:#0f172a;">Loved Your Car Finish?</h2>
      <p style="font-size:13px; color:#475569; max-width:380px; margin:0 auto 20px;">Scan this QR code with your phone camera to review us on Google Maps in 1 tap!</p>
      <div data-standee-qr="1" style="display:inline-block; padding:12px; border:2px solid #0f172a; border-radius:14px; background:#fff;"></div>
      <p style="font-size:12px; color:#475569; margin-top:18px;">${esc(state.settings.address || SHOP_INFO.shortAddress)}</p>
      <p style="font-size:11px; color:#64748b; margin-top:6px;">${esc(SHOP_INFO.devCreditText)}</p>
    </div>
  `;
}

function renderAdminReviews() {
  populateReviewCustomerDropdown();
  const urlInp = document.getElementById('adm-google-url');
  if (urlInp && !urlInp.matches(':focus')) {
    urlInp.value = getGoogleReviewUrl();
  }

  document.querySelectorAll('.rev-adm-filter-btn').forEach((btn) => {
    const active = btn.dataset.revAdmFilter === state.reviewsAdmFilter;
    btn.className = active
      ? 'rev-adm-filter-btn px-2.5 py-1 rounded font-semibold bg-slate-900 text-white'
      : 'rev-adm-filter-btn px-2.5 py-1 rounded font-semibold text-slate-600';
  });

  const all = Object.values(state.reviews || {}).filter(Boolean);
  const badge = document.getElementById('reviews-count-badge');
  const totalEl = document.getElementById('admin-reviews-total');
  if (badge) badge.textContent = String(all.length);
  if (totalEl) totalEl.textContent = String(all.length);

  const q = state.reviewsSearch.trim().toLowerCase();
  const filtered = all
    .filter((r) => {
      if (state.reviewsAdmFilter === 'published' && r.published === false) return false;
      if (state.reviewsAdmFilter === 'draft' && r.published !== false) return false;
      if (!q) return true;
      return `${r.author} ${r.text} ${r.vehicle} ${r.category} ${r.locality}`.toLowerCase().includes(q);
    })
    .sort((a, b) => safeNum(b.createdAt, 0) - safeNum(a.createdAt, 0));

  const list = document.getElementById('admin-reviews-list');
  if (!list) return;

  if (filtered.length === 0) {
    list.innerHTML =
      '<div class="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">No comments yet. Click "Generate Unlimited Comments" to create a fresh batch!</div>';
    return;
  }

  list.innerHTML = filtered
    .map((r) => {
      const stars = '★'.repeat(Math.min(5, Math.max(1, safeNum(r.rating, 5))));
      const pub = r.published !== false;
      return `
        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-amber-600 font-bold">${stars}</span>
              <strong class="text-slate-900">${esc(r.author || 'Guest')}</strong>
              <span class="text-slate-500">${esc([r.vehicle, r.locality].filter(Boolean).join(' • '))}</span>
            </div>
            <span class="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-semibold text-slate-700">${esc(r.category || 'Studio')}</span>
          </div>
          <textarea data-edit-rev-text="${esc(r.id)}" rows="2" class="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800">${esc(r.text)}</textarea>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <button type="button" data-rev-google="${esc(r.id)}" class="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700">
                1-Tap Google Review
              </button>
              <button type="button" data-rev-wa="${esc(r.id)}" class="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800">
                WhatsApp Share
              </button>
              <button type="button" data-rev-toggle="${esc(r.id)}" class="px-2.5 py-1.5 rounded-lg border font-semibold ${
                pub ? 'bg-emerald-50 border-emerald-300 text-emerald-800' : 'bg-white border-slate-300 text-slate-600'
              }">
                ${pub ? 'Published on Site' : 'Draft (Hidden)'}
              </button>
            </div>
            <button type="button" data-rev-del="${esc(r.id)}" class="text-red-700 font-semibold hover:underline">Delete</button>
          </div>
        </div>
      `;
    })
    .join('');
}

async function generateUnlimitedReviewsBatch(overrideCount = null) {
  const category = document.getElementById('gen-rev-cat')?.value || 'All';
  const tone = document.getElementById('gen-rev-tone')?.value || 'Mixed';
  const count = overrideCount || Number(document.getElementById('gen-rev-count')?.value || 10);
  const vehicle = document.getElementById('gen-rev-vehicle')?.value.trim() || '';
  const rating = Number(document.getElementById('gen-rev-rating')?.value || 5);
  const autoPublish = Boolean(document.getElementById('gen-rev-autopub')?.checked);

  let generatedItems = null;
  if (isBackendAvailable()) {
    try {
      const res = await fetch('/api/reviews/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        count,
        category,
        tone,
        vehicle,
        rating,
        autoPublish,
        persist: true,
        actor: 'Admin'
      })
    });
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.items)) {
        generatedItems = json.items;
      }
    }
    } catch {
      // Static fallback below
    }
  }

  if (!generatedItems) {
    const existingTexts = Object.values(state.reviews || {}).map((r) => r.text);
    generatedItems = generateReviewCommentsLocal({
      count,
      category,
      tone,
      vehicle,
      rating,
      existingTexts
    }).map((item) => ({ ...item, published: autoPublish }));

    generatedItems.forEach((item) => {
      state.reviews[item.id] = item;
      syncSet(`reviews/${item.id}`, item);
    });
    recordAudit('REVIEWS_GENERATED', 'REVIEW', `Generated ${generatedItems.length} review comments (${category})`);
  } else {
    generatedItems.forEach((item) => {
      state.reviews[item.id] = item;
    });
  }

  renderAdminReviews();
  showToast(`Generated ${generatedItems.length} unique comments in backend!`, 'success');
}

// ---------------- DEDICATED AUDIT TRAIL INSPECTOR ----------------
function getMergedAuditEntries() {
  const fromBackend = Object.values(state.auditLogs || {}).filter(Boolean);
  const fromLocal = safeStorage.get('pcg_audit_trail_v1', []);
  const byId = new Map();
  [...fromLocal, ...fromBackend].forEach((entry) => {
    if (!entry) return;
    const key = entry.id || `${entry.timestamp}_${entry.action}`;
    if (!byId.has(key)) byId.set(key, entry);
  });
  return Array.from(byId.values()).sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0));
}

function renderAuditInspector() {
  const all = getMergedAuditEntries();
  const categories = ['ALL', 'PRICING', 'IMAGE', 'CATALOG', 'POS_BILL', 'STOCK', 'BOOKING', 'ORDER', 'REVIEW', 'SECURITY'];

  const kpiRow = document.getElementById('audit-kpi-row');
  if (kpiRow) {
    const pricingCnt = all.filter((e) => e.category === 'PRICING').length;
    const imageCnt = all.filter((e) => e.category === 'IMAGE').length;
    const billStockCnt = all.filter((e) => e.category === 'POS_BILL' || e.category === 'STOCK').length;
    const cards = [
      { label: 'Total Audit Events', value: all.length, tone: 'text-slate-900' },
      { label: 'Rate / Price Edits', value: pricingCnt, tone: 'text-amber-700' },
      { label: 'Image Updates', value: imageCnt, tone: 'text-emerald-700' },
      { label: 'POS & Stock Audits', value: billStockCnt, tone: 'text-slate-900' }
    ];
    kpiRow.innerHTML = cards
      .map(
        (c) => `
      <div class="pos-surface rounded-2xl p-4">
        <p class="text-xs font-semibold text-slate-500">${esc(c.label)}</p>
        <p class="mt-1 font-display text-3xl font-bold tabular-nums ${c.tone}">${esc(c.value)}</p>
      </div>`
      )
      .join('');
  }

  const pillsEl = document.getElementById('audit-category-pills');
  if (pillsEl) {
    pillsEl.innerHTML = categories
      .map((cat) => {
        const active = cat === state.auditCategory;
        return `<button type="button" data-audit-cat="${esc(cat)}" class="px-3 py-1 rounded-full text-xs font-semibold border transition-colors ${
          active
            ? 'bg-slate-900 text-white border-slate-900'
            : 'bg-white text-slate-600 border-slate-300 hover:border-amber-500'
        }">${esc(cat)}</button>`;
      })
      .join('');
  }

  const q = state.auditSearch.trim().toLowerCase();
  const filtered = all.filter((a) => {
    if (state.auditCategory !== 'ALL' && (a.category || 'SYSTEM') !== state.auditCategory) return false;
    if (!q) return true;
    return `${a.action} ${a.category} ${a.detail} ${a.actor} ${JSON.stringify(a.before || '')} ${JSON.stringify(a.after || '')}`
      .toLowerCase()
      .includes(q);
  });

  const list = document.getElementById('audit-inspector-list');
  if (!list) return;

  if (filtered.length === 0) {
    list.innerHTML = '<p class="text-xs text-slate-500 p-4 text-center">No audit events match this filter yet.</p>';
    return;
  }

  list.innerHTML = filtered
    .map((a) => {
      const hasDiff = a.before !== null && a.before !== undefined || a.after !== null && a.after !== undefined;
      return `
        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div class="space-y-1 min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-slate-900 text-white font-bold text-[10px]">${esc(a.category || 'SYSTEM')}</span>
              <strong class="text-slate-900">${esc(a.action)}</strong>
              <span class="text-slate-500">by ${esc(a.actor || 'Admin')}</span>
            </div>
            <p class="text-slate-700">${esc(a.detail)}</p>
            ${
              hasDiff
                ? `<p class="text-[11px] text-slate-600">Before: <span class="font-semibold text-red-700">${esc(typeof a.before === 'object' ? JSON.stringify(a.before) : a.before ?? '-')}</span> → After: <span class="font-semibold text-emerald-700">${esc(typeof a.after === 'object' ? JSON.stringify(a.after) : a.after ?? '-')}</span></p>`
                : ''
            }
          </div>
          <span class="text-slate-500 tabular-nums shrink-0">${esc(formatDateTime(a.timestamp))}</span>
        </div>
      `;
    })
    .join('');
}

// ---------------- STOCK LEDGER & SUPPLIERS ----------------
function renderStockSection() {
  const lowItems = Object.values(state.inventory || {}).filter(
    (p) => p && safeNum(p.stockQty, 0) <= safeNum(p.lowStockThreshold, 3)
  );
  const lowBadge = document.getElementById('low-stock-badge');
  if (lowBadge) {
    lowBadge.textContent = String(lowItems.length);
    lowBadge.classList.toggle('hidden', lowItems.length === 0);
  }
  const banner = document.getElementById('low-stock-banner');
  if (banner) {
    if (lowItems.length === 0) {
      banner.classList.add('hidden');
    } else {
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <p class="text-xs font-bold text-red-700">Low &amp; Out-of-Stock Alerts (${lowItems.length} items)</p>
        <div class="flex flex-wrap gap-2">
          ${lowItems
            .map((item) => {
              const sup = state.suppliers[item.supplierId];
              const qty = Math.max(0, safeNum(item.stockQty, 0));
              const waUrl = sup
                ? buildWhatsAppUrl(sup.phone, `Hello ${sup.contact || sup.name}, please send reorder quote for ${item.name} (SKU: ${item.sku}) to Pushpa Car Gallery, Khammam.`)
                : '#';
              return `
                <div class="px-3 py-1.5 rounded-xl bg-white border ${qty <= 0 ? 'border-red-400' : 'border-amber-300'} text-xs flex items-center gap-2">
                  <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${qty <= 0 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}">${qty <= 0 ? 'OUT OF STOCK' : `${esc(qty)} LEFT`}</span>
                  <span><strong>${esc(item.name)}</strong></span>
                  ${sup ? `<a href="${esc(waUrl)}" target="_blank" rel="noopener" class="text-emerald-700 font-bold hover:underline">Reorder (${esc(sup.name)})</a>` : ''}
                </div>`;
            })
            .join('')}
        </div>
      `;
    }
  }

  document.querySelectorAll('.log-type-btn').forEach((btn) => {
    const active = btn.dataset.logType === state.logTypeFilter;
    btn.className = active
      ? 'log-type-btn px-2.5 py-1 rounded font-semibold bg-slate-900 text-white'
      : 'log-type-btn px-2.5 py-1 rounded font-semibold text-slate-600';
  });

  const ledgerEl = document.getElementById('stock-ledger-list');
  if (ledgerEl) {
    const q = state.logSearch.trim().toLowerCase();
    const logs = Object.values(state.stockLogs || {})
      .filter((l) => {
        if (!l) return false;
        if (state.logTypeFilter !== 'ALL' && l.type !== state.logTypeFilter) return false;
        if (q && !`${l.itemName} ${l.reason || ''} ${l.note || ''} ${l.supplier || ''} ${l.invoiceRef || ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0));

    ledgerEl.innerHTML = logs.length
      ? logs
          .map((l) => {
            const delta = safeNum(l.qtyDelta, 0);
            const hasOpenClose = l.openingStock !== undefined && l.closingStock !== undefined;
            return `
          <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-bold px-2 py-0.5 rounded ${
                  l.type === 'IN' || l.type === 'VOID_RESTORE' ? 'bg-emerald-100 text-emerald-800' : l.type === 'SALE' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800'
                }">${esc(l.type)}</span>
                <strong class="text-slate-900">${esc(l.itemName)}</strong>
                ${l.reason ? `<span class="text-[11px] text-slate-600">• ${esc(l.reason)}</span>` : ''}
              </div>
              <p class="text-[11px] text-slate-500 mt-1">
                ${hasOpenClose ? `Opening: <strong>${esc(l.openingStock)}</strong> → Closing: <strong>${esc(l.closingStock)}</strong> | ` : ''}
                ${esc(l.supplier ? `Supplier: ${l.supplier} | ` : '')}${esc(l.invoiceRef ? `Ref: ${l.invoiceRef} | ` : '')}${esc(l.note || '')} • ${esc(l.date || formatDateTime(l.timestamp))}
              </p>
            </div>
            <span class="font-bold tabular-nums text-sm ${delta >= 0 ? 'text-emerald-700' : 'text-red-700'}">${delta >= 0 ? '+' : ''}${esc(delta)}</span>
          </div>`;
          })
          .join('')
      : '<p class="text-xs text-slate-500">No stock movements recorded.</p>';
  }

  const supEl = document.getElementById('suppliers-list');
  if (supEl) {
    const list = Object.values(state.suppliers || {});
    supEl.innerHTML = list.length
      ? list
          .map(
            (s) => `
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
            <div class="flex items-center justify-between">
              <strong class="text-sm text-slate-900">${esc(s.name)}</strong>
              <span class="text-slate-500">${esc(s.city || '')}</span>
            </div>
            <p class="text-slate-600">${esc(s.contact || '')} | ${esc(s.phone)}</p>
            <p class="text-[11px] text-amber-700">${esc(s.categories || '')}</p>
            <div class="pt-1 flex gap-2">
              <a href="${esc(buildWhatsAppUrl(s.phone, `Hello ${s.contact || s.name}, Pushpa Car Gallery Khammam would like to place a spare parts stock order.`))}" target="_blank" rel="noopener" class="font-bold text-emerald-700 hover:underline">WhatsApp Reorder</a>
            </div>
          </div>`
          )
          .join('')
      : '<p class="text-xs text-slate-500">No suppliers added yet.</p>';
  }
}

// ---------------- BILL HISTORY, EXCEL EXPORT & SAFE BACKUP CLEARANCE ----------------
function getBillsExportRows() {
  return Object.values(state.bills || {})
    .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0))
    .map((b) => ({
      'Bill No': b.billNo,
      Date: formatDateTime(b.timestamp),
      Customer: b.customerName || '',
      Phone: b.phone || '',
      Vehicle: b.vehicleNumber || '',
      'Payment Mode': b.paymentMode || '',
      'Khata Settled': b.paymentMode === 'Pending/Khata' ? (b.khataSettled ? 'Yes' : 'Unpaid') : 'Paid',
      Subtotal: safeNum(b.subtotal, 0),
      Discount: safeNum(b.discount, 0),
      'CGST (9%)': safeNum(b.cgstAmount, b.gstEnabled ? safeNum(b.gstAmount, 0) / 2 : 0),
      'SGST (9%)': safeNum(b.sgstAmount, b.gstEnabled ? safeNum(b.gstAmount, 0) / 2 : 0),
      'Grand Total': safeNum(b.grandTotal, 0),
      'Est. Profit': safeNum(b.profit, 0),
      Status: b.voided ? 'VOIDED' : 'ACTIVE'
    }));
}

function getInventoryExportRows() {
  return Object.values(state.inventory || {}).map((p) => {
    const pricing = computeEffectiveOfferPrice(p.sellingPrice, p, 'part', state.offers);
    return {
      SKU: p.sku || '',
      Barcode: p.barcode || '',
      Name: p.name || '',
      Category: p.category || '',
      'Cost Price': safeNum(p.costingPrice, 0),
      MRP: safeNum(p.mrp, 0),
      'Selling Price': safeNum(p.sellingPrice, 0),
      'Offer Price': pricing.finalPrice,
      'Margin %': computeMarginPct(pricing.finalPrice, p.costingPrice),
      'Stock Qty': safeNum(p.stockQty, 0),
      'Low Threshold': safeNum(p.lowStockThreshold, 3),
      Status: p.active !== false ? 'Active' : 'Hidden'
    };
  });
}

function rowsToCsv(rows) {
  if (!rows.length) return '';
  const headers = Object.keys(rows[0]);
  const escCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  return [headers.map(escCsv).join(','), ...rows.map((r) => headers.map((h) => escCsv(r[h])).join(','))].join('\n');
}

function exportBillsCsv() {
  const rows = getBillsExportRows();
  downloadTextFile(`pushpa-car-gallery-bills-${getTodayDateKey()}.csv`, rowsToCsv(rows), 'text/csv;charset=utf-8');
}

function exportInventoryCsv() {
  const rows = getInventoryExportRows();
  downloadTextFile(`pushpa-car-gallery-inventory-${getTodayDateKey()}.csv`, rowsToCsv(rows), 'text/csv;charset=utf-8');
}

function exportWorkbookXlsx({ includeBills = true, includeInventory = true, filenamePrefix = 'pushpa-car-gallery' } = {}) {
  const stamp = getTodayDateKey();
  if (typeof window.XLSX === 'object' && window.XLSX?.utils) {
    const wb = window.XLSX.utils.book_new();
    if (includeBills) {
      const billRows = getBillsExportRows();
      const wsBills = window.XLSX.utils.json_to_sheet(billRows.length ? billRows : [{ Info: 'No Bills Recorded' }]);
      window.XLSX.utils.book_append_sheet(wb, wsBills, 'Sales Bills');
    }
    if (includeInventory) {
      const invRows = getInventoryExportRows();
      const wsInv = window.XLSX.utils.json_to_sheet(invRows.length ? invRows : [{ Info: 'No Inventory Items' }]);
      window.XLSX.utils.book_append_sheet(wb, wsInv, 'Inventory Stock');
    }
    window.XLSX.writeFile(wb, `${filenamePrefix}-${stamp}.xlsx`);
    return true;
  }
  if (includeBills) exportBillsCsv();
  if (includeInventory) exportInventoryCsv();
  return false;
}

function buildBackupObject() {
  return {
    exportedAt: new Date().toISOString(),
    services: state.services,
    inventory: state.inventory,
    offers: state.offers,
    washJobs: state.washJobs,
    bookings: state.bookings,
    slotLocks: state.slotLocks,
    orders: state.orders,
    bills: state.bills,
    expenses: state.expenses,
    stockLogs: state.stockLogs,
    suppliers: state.suppliers,
    siteMedia: state.siteMedia,
    reviews: state.reviews,
    auditLogs: state.auditLogs
  };
}

function downloadFullBackups() {
  const stamp = getTodayDateKey();
  exportWorkbookXlsx({ includeBills: true, includeInventory: true, filenamePrefix: 'pushpa-car-gallery-full-backup' });
  downloadTextFile(
    `pushpa-car-gallery-backup-${stamp}.json`,
    JSON.stringify(buildBackupObject(), null, 2),
    'application/json'
  );
}

const IMPORTABLE_NODES = [
  'services',
  'inventory',
  'offers',
  'washJobs',
  'bookings',
  'slotLocks',
  'orders',
  'bills',
  'expenses',
  'stockLogs',
  'suppliers',
  'siteMedia',
  'reviews',
  'auditLogs',
  'settings'
];

function buildNormalizedWashJob(job, patch = {}) {
  const merged = { ...(job || {}), ...(patch || {}) };
  const veh = String(merged.vehicleNumber || 'TS04XX0000').trim().toUpperCase();
  const phoneStr = String(merged.phone || '9848088319').trim();
  return {
    ...merged,
    id: merged.id || generateCode('JOB'),
    jobCode: merged.jobCode || generateCode('JOB'),
    vehicleNumber: veh.length >= 3 ? veh : `${veh}000`.slice(0, 4),
    customerName: String(merged.customerName || 'Walk-In Guest').trim() || 'Walk-In Guest',
    phone: phoneStr,
    serviceName: String(merged.serviceName || 'Foam Wash').trim() || 'Foam Wash',
    bay: String(merged.bay || 'Bay 1').trim() || 'Bay 1',
    status: normalizeWashStage(merged.status || 'Queued'),
    estMins: Math.min(2880, Math.max(10, safeNum(merged.estMins, 45))),
    startedAt: safeNum(merged.startedAt, Date.now()),
    stageUpdatedAt: safeNum(merged.stageUpdatedAt, Date.now()),
    totalEstimate: Math.max(0, safeNum(merged.totalEstimate, 0))
  };
}

function buildNormalizedBooking(b, patch = {}) {
  const merged = { ...(b || {}), ...(patch || {}) };
  let custName = String(merged.customerName || 'Guest').trim();
  if (custName.length < 2) custName = `${custName} Guest`.trim();
  let phone = String(merged.phone || '9848088319').trim();
  if (phone.length < 10) phone = '9848088319';
  let veh = String(merged.vehicleNumber || 'TS04XX0000').trim().toUpperCase();
  if (veh.length < 3) veh = 'TS04XX0000';
  return {
    ...merged,
    id: merged.id || generateCode('BKG'),
    bookingCode: merged.bookingCode || generateCode('PCG'),
    customerName: custName.slice(0, 120),
    phone: phone.slice(0, 20),
    vehicleNumber: veh.slice(0, 32),
    vehicleType: merged.vehicleType || 'SUV',
    date: merged.date || getTodayDateKey(),
    timeSlot: merged.timeSlot || '10:00',
    status: normalizeWashStage(merged.status || 'Queued'),
    totalEstimate: Math.max(0, safeNum(merged.totalEstimate, 0)),
    createdAt: safeNum(merged.createdAt, Date.now())
  };
}

function didCloudWriteBlock(results) {
  return Array.isArray(results) && results.some((r) => r && r.blocked);
}

async function clearDailyOrOpsScope(scope) {
  const configs = {
    today_all: {
      title: "Clear Today's Dashboard Data?",
      message:
        "Auto-downloads a full Excel + JSON backup, then clears today's Wash Jobs, today's Bookings, today's Settled Bills (unpaid Khata preserved), today's Completed Orders, and today's Expenses.",
      confirmLabel: "Backup & Clear Today's",
      toastOk: "Today's wash jobs, bookings, settled bills & expenses cleared."
    },
    wash_and_bookings: {
      title: 'Clear All Wash Jobs & Bookings?',
      message:
        'Auto-downloads a full backup first, then clears ALL Live Service Bay Wash Jobs (including Foam Wash / Active) and ALL Bookings.',
      confirmLabel: 'Backup & Clear Wash + Bookings',
      toastOk: 'All Wash Jobs & Bookings cleared.'
    },
    all_ops: {
      title: 'Clear All Operational / Test Data?',
      message:
        'Auto-downloads a full backup first, then clears ALL Wash Jobs, Bookings, Orders, Settled Bills (unpaid Khata preserved), Expenses, Stock Logs, and Audit Logs. Services, Spare Parts, Offers & Settings are kept.',
      confirmLabel: 'Backup & Clear Operational Data',
      toastOk: 'All operational & test data cleared (Catalog & Settings kept).'
    }
  };
  const cfg = configs[scope];
  if (!cfg) return;

  const ok = await openConfirmModal({
    title: cfg.title,
    message: cfg.message,
    confirmLabel: cfg.confirmLabel,
    destructive: true,
    requirePin: true,
    verifyPinFn: verifyAdminPin
  });
  if (!ok) return;

  downloadFullBackups();
  const todayCutoff = getPeriodCutoff('today');
  const todayKey = getTodayDateKey();
  const syncTasks = [];

  if (scope === 'today_all') {
    const keptJobs = {};
    Object.entries(state.washJobs || {}).forEach(([id, j]) => {
      if (j && safeNum(j.startedAt, 0) < todayCutoff) keptJobs[id] = j;
    });
    state.washJobs = keptJobs;
    syncTasks.push(syncSet('washJobs', keptJobs));

    const keptBookings = {};
    Object.entries(state.bookings || {}).forEach(([id, b]) => {
      if (b && safeNum(b.createdAt, 0) < todayCutoff && b.date !== todayKey) keptBookings[id] = b;
    });
    state.bookings = keptBookings;
    syncTasks.push(syncSet('bookings', keptBookings));

    const keptBills = {};
    Object.entries(state.bills || {}).forEach(([id, b]) => {
      if (!b) return;
      const isUnpaidKhata = !b.voided && b.paymentMode === 'Pending/Khata' && !b.khataSettled;
      if (isUnpaidKhata || safeNum(b.timestamp, 0) < todayCutoff) keptBills[id] = b;
    });
    state.bills = keptBills;
    syncTasks.push(syncSet('bills', keptBills));

    const keptOrders = {};
    Object.entries(state.orders || {}).forEach(([id, o]) => {
      if (!o) return;
      const isToday = safeNum(o.createdAt, 0) >= todayCutoff;
      if (!isToday || (o.status !== 'Completed' && o.status !== 'Cancelled')) keptOrders[id] = o;
    });
    state.orders = keptOrders;
    syncTasks.push(syncSet('orders', keptOrders));

    const keptExpenses = {};
    Object.entries(state.expenses || {}).forEach(([id, ex]) => {
      if (ex && ex.date !== todayKey && safeNum(ex.timestamp, 0) < todayCutoff) keptExpenses[id] = ex;
    });
    state.expenses = keptExpenses;
    syncTasks.push(syncSet('expenses', keptExpenses));
  } else if (scope === 'wash_and_bookings') {
    state.washJobs = {};
    state.bookings = {};
    syncTasks.push(syncSet('washJobs', {}));
    syncTasks.push(syncSet('bookings', {}));
  } else if (scope === 'all_ops') {
    state.washJobs = {};
    state.bookings = {};
    state.orders = {};
    state.expenses = {};
    state.stockLogs = {};
    state.auditLogs = {};
    safeStorage.remove('pcg_audit_log_v1');

    const preservedKhata = {};
    Object.entries(state.bills || {}).forEach(([id, b]) => {
      if (b && !b.voided && b.paymentMode === 'Pending/Khata' && !b.khataSettled) {
        preservedKhata[id] = b;
      }
    });
    state.bills = preservedKhata;

    syncTasks.push(syncSet('washJobs', {}));
    syncTasks.push(syncSet('bookings', {}));
    syncTasks.push(syncSet('orders', {}));
    syncTasks.push(syncSet('bills', preservedKhata));
    syncTasks.push(syncSet('expenses', {}));
    syncTasks.push(syncSet('stockLogs', {}));
    syncTasks.push(syncSet('auditLogs', {}));
  }

  recordAudit('DATA_CLEARANCE', 'SYSTEM', `Daily Dash clearance executed (${scope})`);
  const results = await Promise.all(syncTasks);
  renderAll();
  renderAnalytics();

  const blocked = results.some((r) => didCloudWriteBlock(r));
  showToast(
    blocked
      ? `${cfg.toastOk} (Saved locally — Firebase Rules blocked cloud write; enable Auth or Testing Rules JSON in Settings.)`
      : cfg.toastOk,
    blocked ? 'warning' : 'success'
  );
}

function buildTestingSampleJson() {
  const now = Date.now();
  const today = getTodayDateKey();
  return {
    washJobs: {
      job_test_foam_1: {
        id: 'job_test_foam_1',
        jobCode: 'JOB-201',
        bookingId: 'bkg_test_1',
        bookingCode: 'PCG-2001',
        vehicleNumber: 'TS04EX4590',
        carModel: 'Hyundai Creta SX',
        vehicleType: 'SUV',
        customerName: 'Srinivas Rao',
        phone: '+91 98482 31045',
        serviceId: 'srv_foam_wash',
        serviceName: 'Signature Snow Foam Wash & Vacuum',
        bay: 'Bay 1',
        estMins: 45,
        startedAt: now - 15 * 60000,
        stageUpdatedAt: now - 5 * 60000,
        status: 'Foam Wash / Service In Progress',
        totalEstimate: 699,
        billed: false
      }
    },
    bookings: {
      bkg_test_1: {
        id: 'bkg_test_1',
        bookingCode: 'PCG-2001',
        customerName: 'Srinivas Rao',
        phone: '+91 98482 31045',
        vehicleNumber: 'TS04EX4590',
        vehicleModel: 'Hyundai Creta SX',
        vehicleType: 'SUV',
        serviceIds: ['srv_foam_wash'],
        serviceNames: ['Signature Snow Foam Wash & Vacuum'],
        date: today,
        timeSlot: '10:00',
        gpsLocation: '',
        totalEstimate: 699,
        status: 'Foam Wash / Service In Progress',
        createdAt: now - 20 * 60000
      }
    },
    bills: {
      bill_test_1: {
        id: 'bill_test_1',
        billNo: 'PCG-INV-2604',
        customerName: 'Karthik Reddy',
        phone: '+91 98485 20190',
        vehicleNumber: 'TS04EJ1109',
        items: [
          {
            id: 'srv_foam_wash',
            kind: 'service',
            name: 'Signature Snow Foam Wash & Vacuum (SUV)',
            qty: 1,
            unitPrice: 699,
            unitCost: 175
          }
        ],
        subtotal: 699,
        discount: 0,
        gstEnabled: false,
        gstAmount: 0,
        grandTotal: 699,
        paymentMode: 'UPI',
        cashGiven: 0,
        changeReturned: 0,
        profit: 524,
        timestamp: now - 10 * 60000
      }
    },
    expenses: {
      exp_test_1: {
        id: 'exp_test_1',
        category: 'Chemicals & Consumables',
        amount: 250,
        date: today,
        note: 'Snow foam shampoo refill',
        timestamp: now - 5 * 60000
      }
    }
  };
}

function normalizeImportedCollection(node, rawVal) {
  if (rawVal === null || rawVal === undefined) return {};
  if (node === 'siteMedia' || node === 'settings' || node === 'slotLocks') {
    return rawVal && typeof rawVal === 'object' && !Array.isArray(rawVal) ? rawVal : {};
  }
  const out = {};
  const entries = Array.isArray(rawVal)
    ? rawVal.map((item, idx) => [item?.id || `${node.slice(0, 3)}_${idx + 1}`, item])
    : typeof rawVal === 'object'
      ? Object.entries(rawVal)
      : [];
  for (const [k, item] of entries) {
    if (!item || typeof item !== 'object') continue;
    const id = item.id || k;
    let normalized = { ...item, id };
    if (node === 'washJobs') normalized = buildNormalizedWashJob(normalized);
    if (node === 'bookings') normalized = buildNormalizedBooking(normalized);
    out[id] = normalized;
  }
  return out;
}

function summarizeImportJsonText(rawText) {
  const summaryEl = document.getElementById('json-import-summary');
  if (!summaryEl) return null;
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    summaryEl.textContent = 'Paste or upload JSON to preview';
    summaryEl.className = 'text-[11px] font-semibold text-slate-500';
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      summaryEl.textContent = 'JSON root must be an object { "washJobs": ..., "bookings": ... }';
      summaryEl.className = 'text-[11px] font-bold text-red-700';
      return null;
    }
    const matched = IMPORTABLE_NODES.filter((k) => Object.prototype.hasOwnProperty.call(parsed, k));
    if (matched.length === 0) {
      summaryEl.textContent = 'No recognized nodes found (expected washJobs, bookings, bills, services, inventory, etc.)';
      summaryEl.className = 'text-[11px] font-bold text-amber-700';
      return null;
    }
    const parts = matched.map((k) => {
      const val = parsed[k];
      const count = val && typeof val === 'object' ? (Array.isArray(val) ? val.length : Object.keys(val).length) : 0;
      return `${k}: ${count}`;
    });
    summaryEl.textContent = `Valid JSON • ${parts.join(' | ')}`;
    summaryEl.className = 'text-[11px] font-bold text-emerald-700';
    return { parsed, matched };
  } catch (err) {
    summaryEl.textContent = `Invalid JSON: ${err?.message || 'Syntax error'}`;
    summaryEl.className = 'text-[11px] font-bold text-red-700';
    return null;
  }
}

function openJsonImportModal(presetPayload = null) {
  const modal = document.getElementById('json-import-modal');
  const ta = document.getElementById('json-import-text');
  if (!modal || !ta) return;
  if (presetPayload) {
    ta.value = JSON.stringify(presetPayload, null, 2);
  } else if (!ta.value.trim()) {
    ta.value = JSON.stringify(buildTestingSampleJson(), null, 2);
  }
  summarizeImportJsonText(ta.value);
  modal.classList.remove('hidden');
}

function bindJsonImportModalEvents() {
  const modal = document.getElementById('json-import-modal');
  const ta = document.getElementById('json-import-text');
  const fileInp = document.getElementById('json-import-file');
  if (!modal || !ta) return;

  document.getElementById('close-json-import-modal')?.addEventListener('click', () => {
    modal.classList.add('hidden');
  });

  ta.addEventListener('input', () => summarizeImportJsonText(ta.value));

  fileInp?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      ta.value = text;
      summarizeImportJsonText(text);
      showToast(`Loaded ${file.name} into JSON editor.`, 'info');
    } catch {
      showToast('Could not read the selected JSON file.', 'error');
    } finally {
      fileInp.value = '';
    }
  });

  document.getElementById('json-preset-testing-btn')?.addEventListener('click', () => {
    ta.value = JSON.stringify(buildTestingSampleJson(), null, 2);
    summarizeImportJsonText(ta.value);
  });

  document.getElementById('json-preset-empty-ops-btn')?.addEventListener('click', () => {
    ta.value = JSON.stringify(
      {
        washJobs: {},
        bookings: {},
        orders: {},
        bills: {},
        expenses: {},
        stockLogs: {},
        auditLogs: {}
      },
      null,
      2
    );
    summarizeImportJsonText(ta.value);
  });

  document.getElementById('json-preset-current-btn')?.addEventListener('click', () => {
    ta.value = JSON.stringify(buildBackupObject(), null, 2);
    summarizeImportJsonText(ta.value);
  });

  document.getElementById('json-import-download-btn')?.addEventListener('click', () => {
    const parsed = summarizeImportJsonText(ta.value);
    if (!parsed) {
      showToast('Fix JSON syntax errors before downloading.', 'warning');
      return;
    }
    downloadTextFile(`pushpa-testing-data-${getTodayDateKey()}.json`, ta.value, 'application/json');
    showToast('JSON downloaded.', 'success');
  });

  document.getElementById('json-import-apply-btn')?.addEventListener('click', async () => {
    const check = summarizeImportJsonText(ta.value);
    if (!check) {
      showToast('Please enter valid JSON with recognized nodes before applying.', 'warning');
      return;
    }
    const mode = document.getElementById('json-import-mode')?.value || 'replace';
    const autoBackup = Boolean(document.getElementById('json-import-autobackup')?.checked);
    const { parsed, matched } = check;

    const ok = await openConfirmModal({
      title: `Apply Imported JSON (${mode === 'merge' ? 'Merge' : 'Replace'})?`,
      message: `Updates ${matched.join(', ')} in Admin, Customer Storefront, and Firebase RTDB.`,
      confirmLabel: 'Authorize & Import JSON',
      destructive: mode === 'replace',
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;

    if (autoBackup) downloadFullBackups();

    const syncTasks = [];
    for (const node of matched) {
      const normalizedVal = normalizeImportedCollection(node, parsed[node]);
      if (node === 'siteMedia') {
        const nextVal = mode === 'merge' ? { ...state.siteMedia, ...normalizedVal } : { ...DEFAULT_SITE_MEDIA, ...normalizedVal };
        state.siteMedia = nextVal;
        syncTasks.push(syncSet('siteMedia', nextVal));
      } else if (node === 'settings') {
        const nextVal = { ...state.settings, ...normalizedVal };
        state.settings = nextVal;
        syncTasks.push(syncSet('settings', nextVal));
      } else {
        const nextVal = mode === 'merge' ? { ...(state[node] || {}), ...normalizedVal } : normalizedVal;
        state[node] = nextVal;
        syncTasks.push(syncSet(node, nextVal));
      }
    }

    recordAudit('JSON_IMPORTED', 'SYSTEM', `Imported JSON (${mode}) for nodes: ${matched.join(', ')}`);
    const results = await Promise.all(syncTasks);
    renderAll();
    renderAnalytics();
    modal.classList.add('hidden');

    const blocked = results.some((r) => didCloudWriteBlock(r));
    showToast(
      blocked
        ? `Imported ${matched.length} node(s) locally — Firebase Rules blocked cloud write. Paste Testing Rules JSON in Settings to sync to cloud.`
        : `Imported & synced ${matched.length} node(s) to Cloud!`,
      blocked ? 'warning' : 'success'
    );
  });
}

function renderBillsHistory() {
  const unpaidKhata = Object.values(state.bills || {}).filter(
    (b) => b && !b.voided && b.paymentMode === 'Pending/Khata' && !b.khataSettled
  );
  const khataBadge = document.getElementById('khata-badge');
  if (khataBadge) {
    khataBadge.textContent = String(unpaidKhata.length);
    khataBadge.classList.toggle('hidden', unpaidKhata.length === 0);
  }
  const khataBanner = document.getElementById('khata-summary-banner');
  if (khataBanner) {
    if (unpaidKhata.length === 0) {
      khataBanner.classList.add('hidden');
    } else {
      const khataTotal = unpaidKhata.reduce((s, b) => s + safeNum(b.grandTotal, 0), 0);
      khataBanner.classList.remove('hidden');
      khataBanner.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs font-bold text-amber-900">Pending / Khata Receivables: ${unpaidKhata.length} bill(s) totaling ${esc(formatINR(khataTotal))} (Protected during clearance)</p>
        </div>
        <div class="flex flex-wrap gap-2">
          ${unpaidKhata
            .map(
              (b) => `
            <div class="px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-xs flex items-center gap-2">
              <span><strong>${esc(b.billNo)}</strong> • ${esc(b.customerName)} (${esc(formatINR(b.grandTotal))})</span>
              <button type="button" data-khata-settle="${esc(b.id)}" class="px-2 py-0.5 rounded bg-emerald-700 text-white font-bold hover:bg-emerald-800">Mark Paid</button>
            </div>`
            )
            .join('')}
        </div>
      `;
    }
  }

  const wrap = document.getElementById('bills-history-list');
  if (!wrap) return;
  const q = state.billsSearch.trim().toLowerCase();
  const rows = Object.values(state.bills || {})
    .filter((b) => {
      if (!b) return false;
      if (!q) return true;
      return `${b.billNo} ${b.customerName} ${b.phone} ${b.vehicleNumber}`.toLowerCase().includes(q);
    })
    .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0));

  if (rows.length === 0) {
    wrap.innerHTML = '<p class="text-xs text-slate-500 p-4 text-center">No invoices found.</p>';
    return;
  }

  wrap.innerHTML = `
    <table class="w-full text-xs text-left border-collapse">
      <thead>
        <tr class="border-b border-slate-200 text-slate-600">
          <th class="py-2 pr-3">Bill No</th>
          <th class="py-2 px-2">Customer &amp; Vehicle</th>
          <th class="py-2 px-2">Mode</th>
          <th class="py-2 px-2">Total</th>
          <th class="py-2 px-2">Profit</th>
          <th class="py-2 pl-2 text-right">Actions</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .map((b) => {
            const isUnpaidKhata = b.paymentMode === 'Pending/Khata' && !b.khataSettled;
            return `
          <tr class="border-b border-slate-100 ${b.voided ? 'opacity-50 line-through' : ''}">
            <td class="py-2.5 pr-3">
              <strong class="block">${esc(b.billNo)}</strong>
              <span class="text-[10px] text-slate-500">${esc(formatDateTime(b.timestamp))}</span>
            </td>
            <td class="py-2.5 px-2">${esc(b.customerName || 'Guest')} | ${esc(b.vehicleNumber || '-')}</td>
            <td class="py-2.5 px-2">
              <span class="${isUnpaidKhata ? 'px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold' : ''}">${esc(b.paymentMode)}${b.khataSettled && b.paymentMode === 'Pending/Khata' ? ' (Paid)' : ''}</span>
            </td>
            <td class="py-2.5 px-2 font-bold tabular-nums">${esc(formatINR(b.grandTotal))}</td>
            <td class="py-2.5 px-2 text-emerald-700 font-semibold tabular-nums">${esc(formatINR(b.profit))}</td>
            <td class="py-2.5 pl-2 text-right space-x-2">
              <button type="button" data-bill-reprint="${esc(b.id)}" class="font-semibold text-slate-900 hover:underline">Reprint</button>
              <button type="button" data-bill-wa="${esc(b.id)}" class="font-semibold text-emerald-700 hover:underline">WhatsApp</button>
              ${!b.voided ? `<button type="button" data-bill-void="${esc(b.id)}" class="font-semibold text-red-700 hover:underline">Void</button>` : '<span>Voided</span>'}
            </td>
          </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  `;
}

function renderExpensesSection() {
  const dateInp = document.getElementById('exp-date');
  if (dateInp && !dateInp.value) dateInp.value = getTodayDateKey();

  const rows = Object.values(state.expenses || {})
    .filter(Boolean)
    .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0));
  const total = rows.reduce((s, r) => s + safeNum(r.amount, 0), 0);
  const badge = document.getElementById('expenses-total-badge');
  if (badge) badge.textContent = `Total: ${formatINR(total)}`;

  const wrap = document.getElementById('expenses-list');
  if (!wrap) return;
  if (rows.length === 0) {
    wrap.innerHTML = '<p class="text-xs text-slate-500 p-3 text-center">No shop expenses logged yet.</p>';
    return;
  }

  wrap.innerHTML = `
    <table class="w-full text-xs text-left border-collapse">
      <thead>
        <tr class="border-b border-slate-200 text-slate-600">
          <th class="py-2 pr-3">Date</th>
          <th class="py-2 px-2">Category</th>
          <th class="py-2 px-2">Note</th>
          <th class="py-2 px-2">Amount</th>
          <th class="py-2 pl-2 text-right">Action</th>
        </tr>
      </thead>
      <tbody>
        ${rows
          .slice(0, 40)
          .map(
            (r) => `
          <tr class="border-b border-slate-100">
            <td class="py-2 pr-3 tabular-nums">${esc(r.date || getTodayDateKey(new Date(safeNum(r.timestamp, Date.now()))))}</td>
            <td class="py-2 px-2 font-semibold text-slate-800">${esc(r.category || 'Expense')}</td>
            <td class="py-2 px-2 text-slate-600">${esc(r.note || '-')}</td>
            <td class="py-2 px-2 font-bold text-red-700 tabular-nums">${esc(formatINR(r.amount))}</td>
            <td class="py-2 pl-2 text-right">
              <button type="button" data-del-expense="${esc(r.id)}" class="font-semibold text-red-700 hover:underline">Delete</button>
            </td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
  `;
}

// ---------------- SETTINGS FORM ----------------
function renderSettingsForm() {
  const s = state.settings;
  const setVal = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.value = v ?? '';
  };
  setVal('set-shop-name', s.shopName || SHOP_INFO.name);
  setVal('set-proprietor', s.proprietor || SHOP_INFO.proprietor);
  setVal('set-phone', s.phone || SHOP_INFO.phone);
  setVal('set-upi', s.upiId || SHOP_INFO.upiId);
  setVal('set-gstin', s.gstin || SHOP_INFO.defaultGstin);
  setVal('set-google-url', getGoogleReviewUrl());
  setVal('set-bay-cap', safeNum(s.defaultBayCapacity, SHOP_INFO.defaultBayCapacity));
  setVal('set-autolock', safeNum(s.autoLockMinutes, 15));

  const logoSrc = sanitizeUrl(state.siteMedia?.logo, 'pushpacarlogo.jpg');
  const gateLogo = document.getElementById('gate-logo-img');
  const adminLogo = document.getElementById('admin-logo-img');
  if (gateLogo) gateLogo.src = logoSrc;
  if (adminLogo) adminLogo.src = logoSrc;
}

// ---------------- MODALS FOR CATALOG / STOCK / SUPPLIER / CUSTOM ----------------
function openEntityModal(title, fieldsHtml, onSubmit) {
  const modal = document.getElementById('entity-modal');
  const titleEl = document.getElementById('entity-modal-title');
  const form = document.getElementById('entity-modal-form');
  if (!modal || !form) return;
  if (titleEl) titleEl.textContent = title;
  form.innerHTML = fieldsHtml;
  modal.classList.remove('hidden');

  form.onsubmit = (e) => {
    e.preventDefault();
    onSubmit(form);
    modal.classList.add('hidden');
  };
}

function buildPresetSelectHtml(currentImg) {
  return `
    <select data-preset-target="image" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs">
      <option value="">Choose Preset Studio Photo...</option>
      ${STUDIO_PRESET_IMAGES.map((p) => `<option value="${esc(p.url)}" ${currentImg === p.url ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}
    </select>
  `;
}

function openPartModal(existing = null) {
  const isNew = !existing;
  const supOptions = Object.values(state.suppliers || {})
    .map((s) => `<option value="${esc(s.id)}" ${existing?.supplierId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
    .join('');

  const catOptions = ADMIN_ITEM_CATEGORIES
    .map((c) => `<option value="${esc(c)}" ${existing?.category === c ? 'selected' : ''}>${esc(c)}</option>`)
    .join('');

  const currentImg = existing?.image || 'assets/part-spares.jpg';

  openEntityModal(
    isNew ? 'Add Spare Part / Accessory' : `Edit ${existing.name}`,
    `
      <div class="grid grid-cols-3 gap-2">
        <div><label class="text-xs font-semibold text-slate-600">SKU *</label><input name="sku" required value="${esc(existing?.sku || generateCode('SKU'))}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Barcode</label><input name="barcode" value="${esc(existing?.barcode || '')}" placeholder="Optional" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Category *</label><select name="category" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white">${catOptions}</select></div>
      </div>
      <div><label class="text-xs font-semibold text-slate-600">Item Name *</label><input name="name" required value="${esc(existing?.name || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      <div><label class="text-xs font-semibold text-slate-600">Brand Compatibility</label><input name="brandCompatibility" value="${esc(existing?.brandCompatibility || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      <div class="grid grid-cols-4 gap-2">
        <div><label class="text-xs font-semibold text-slate-600">Cost ₹</label><input name="costingPrice" type="number" min="0" required value="${esc(existing?.costingPrice ?? 500)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Sell ₹</label><input name="sellingPrice" type="number" min="0" required value="${esc(existing?.sellingPrice ?? 900)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">MRP ₹</label><input name="mrp" type="number" min="0" value="${esc(existing?.mrp ?? 1200)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Stock</label><input name="stockQty" type="number" min="0" required value="${esc(existing?.stockQty ?? 5)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="text-xs font-semibold text-slate-600">Offer Type</label>
          <select name="discountType" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="none" ${(existing?.discountType || 'none') === 'none' ? 'selected' : ''}>No Item Discount</option>
            <option value="pct" ${existing?.discountType === 'pct' ? 'selected' : ''}>Percentage (%)</option>
            <option value="flat" ${existing?.discountType === 'flat' ? 'selected' : ''}>Flat ₹ Off</option>
          </select>
        </div>
        <div><label class="text-xs font-semibold text-slate-600">Discount Value</label><input name="discountValue" type="number" min="0" value="${esc(existing?.discountValue ?? 0)}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Low Stock Alert At</label><input name="lowStockThreshold" type="number" min="0" value="${esc(existing?.lowStockThreshold ?? 3)}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Supplier</label><select name="supplierId" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white"><option value="">Direct / Walk-in</option>${supOptions}</select></div>
      </div>
      <div><label class="text-xs font-semibold text-slate-600">Warranty Text</label><input name="warrantyText" value="${esc(existing?.warrantyText || '1-Year Genuine Warranty')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex items-center gap-3">
          <img data-modal-img-preview="1" src="${esc(sanitizeUrl(currentImg, 'assets/part-spares.jpg'))}" alt="Preview" class="w-16 h-16 rounded-xl object-cover border border-slate-300 shrink-0" />
          <div class="flex-1 min-w-0">
            <label class="text-xs font-semibold text-slate-600">Image Path / URL</label>
            <input name="image" value="${esc(currentImg)}" class="w-full mt-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs" />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>${buildPresetSelectHtml(currentImg)}</div>
          <div><label class="block w-full mt-1 text-center py-2 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer">Upload Any Photo<input type="file" accept="image/*" data-upload-target="image" class="hidden" /></label></div>
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-700 text-white font-bold">${isNew ? 'Create Part' : 'Save Changes'}</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const data = {
        sku: String(fd.get('sku')).trim(),
        barcode: String(fd.get('barcode') || '').trim(),
        name: String(fd.get('name')).trim(),
        category: String(fd.get('category')).trim(),
        brandCompatibility: String(fd.get('brandCompatibility') || '').trim(),
        costingPrice: Math.max(0, safeNum(fd.get('costingPrice'), 0)),
        sellingPrice: Math.max(0, safeNum(fd.get('sellingPrice'), 0)),
        mrp: Math.max(0, safeNum(fd.get('mrp'), 0)),
        discountType: String(fd.get('discountType') || 'none'),
        discountValue: Math.max(0, safeNum(fd.get('discountValue'), 0)),
        stockQty: Math.max(0, safeNum(fd.get('stockQty'), 0)),
        lowStockThreshold: Math.max(0, safeNum(fd.get('lowStockThreshold'), 3)),
        supplierId: String(fd.get('supplierId') || ''),
        warrantyText: String(fd.get('warrantyText') || '').trim(),
        image: sanitizeUrl(String(fd.get('image') || ''), 'assets/part-spares.jpg'),
        active: existing ? existing.active !== false : true
      };
      if (isNew) {
        const res = syncPushWithId('inventory', data);
        state.inventory[res.id] = res.payload;
      } else {
        state.inventory[existing.id] = { ...existing, ...data };
        syncUpdate(`inventory/${existing.id}`, data);
      }
      renderCatalogTables();
      renderPosCatalog();
      renderStockSection();
      showToast('Inventory catalog synced live.', 'success');
    }
  );
}

function openServiceModal(existing = null) {
  const isNew = !existing;
  const currentImg = existing?.image || 'assets/service-ceramic.jpg';
  openEntityModal(
    isNew ? 'Add Wash / Coating Service' : `Edit ${existing.name}`,
    `
      <div><label class="text-xs font-semibold text-slate-600">Service Name *</label><input name="name" required value="${esc(existing?.name || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Category *</label><input name="category" required value="${esc(existing?.category || 'Coatings & Sealants')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Duration (Mins)</label><input name="durationMins" type="number" min="15" required value="${esc(existing?.durationMins ?? 60)}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div><label class="text-xs font-semibold text-slate-600">Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">${esc(existing?.description || '')}</textarea></div>
      <div class="grid grid-cols-4 gap-2">
        <div><label class="text-xs font-semibold text-slate-600">Hatch ₹</label><input name="Hatchback" type="number" min="0" required value="${esc(existing?.prices?.Hatchback ?? 499)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Sedan ₹</label><input name="Sedan" type="number" min="0" required value="${esc(existing?.prices?.Sedan ?? 599)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">SUV ₹</label><input name="SUV" type="number" min="0" required value="${esc(existing?.prices?.SUV ?? 699)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Luxury ₹</label><input name="Luxury" type="number" min="0" required value="${esc(existing?.prices?.Luxury ?? 999)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
        <div class="flex items-center gap-3">
          <img data-modal-img-preview="1" src="${esc(sanitizeUrl(currentImg, 'assets/service-ceramic.jpg'))}" alt="Preview" class="w-16 h-16 rounded-xl object-cover border border-slate-300 shrink-0" />
          <div class="flex-1 min-w-0">
            <label class="text-xs font-semibold text-slate-600">Image Path / URL</label>
            <input name="image" value="${esc(currentImg)}" class="w-full mt-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs" />
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
          <div>${buildPresetSelectHtml(currentImg)}</div>
          <div><label class="block w-full mt-1 text-center py-2 px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer">Upload Any Photo<input type="file" accept="image/*" data-upload-target="image" class="hidden" /></label></div>
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold">${isNew ? 'Create Service' : 'Save Changes'}</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const data = {
        name: String(fd.get('name')).trim(),
        category: String(fd.get('category')).trim(),
        durationMins: Math.max(15, safeNum(fd.get('durationMins'), 60)),
        description: String(fd.get('description') || '').trim(),
        image: sanitizeUrl(String(fd.get('image') || ''), 'assets/service-ceramic.jpg'),
        inclusions: existing?.inclusions || ['Studio Surface Prep', 'Precision Application', 'Final Quality Check'],
        prices: {
          Hatchback: Math.max(0, safeNum(fd.get('Hatchback'), 0)),
          Sedan: Math.max(0, safeNum(fd.get('Sedan'), 0)),
          SUV: Math.max(0, safeNum(fd.get('SUV'), 0)),
          Luxury: Math.max(0, safeNum(fd.get('Luxury'), 0))
        },
        active: existing ? existing.active !== false : true
      };
      if (isNew) {
        const res = syncPushWithId('services', data);
        state.services[res.id] = res.payload;
        recordAudit('SERVICE_CREATED', 'CATALOG', `Created service ${data.name}`);
      } else {
        if (JSON.stringify(existing.prices) !== JSON.stringify(data.prices)) {
          recordAudit('SERVICE_RATE_CHANGED', 'PRICING', `Updated rates for ${data.name}`, existing.prices, data.prices);
        }
        if (existing.image !== data.image) {
          recordAudit('SERVICE_IMAGE_CHANGED', 'IMAGE', `Updated image for ${data.name}`, existing.image, data.image);
        }
        state.services[existing.id] = { ...existing, ...data };
        syncUpdate(`services/${existing.id}`, data);
      }
      renderCatalogTables();
      renderPosCatalog();
      showToast('Service package synced live.', 'success');
    }
  );
}

function openOfferModal(existing = null) {
  const isNew = !existing;
  const catOptions = ADMIN_ITEM_CATEGORIES.concat(['Foam Wash', 'Interior Spa', 'Coatings & Sealants', 'PPF', 'Restoration & Styling'])
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .map((c) => `<option value="${esc(c)}" ${existing?.targetValue === c ? 'selected' : ''}>${esc(c)}</option>`)
    .join('');

  openEntityModal(
    isNew ? 'Create Promo / Offer' : `Edit ${existing.title}`,
    `
      <div><label class="text-xs font-semibold text-slate-600">Offer Title *</label><input name="title" required value="${esc(existing?.title || '')}" placeholder="e.g., Monsoon Foam & Detailing 10% Off" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="text-xs font-semibold text-slate-600">Offer Type</label>
          <select name="offerType" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="pct" ${existing?.offerType === 'pct' ? 'selected' : ''}>% Discount</option>
            <option value="flat" ${existing?.offerType === 'flat' ? 'selected' : ''}>Flat ₹ Off</option>
            <option value="combo" ${existing?.offerType === 'combo' ? 'selected' : ''}>Combo Deal</option>
          </select>
        </div>
        <div><label class="text-xs font-semibold text-slate-600">Value (% or ₹)</label><input name="value" type="number" min="0" value="${esc(existing?.value ?? 10)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Combo ₹ (if Combo)</label><input name="comboPrice" type="number" min="0" value="${esc(existing?.comboPrice ?? 0)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="text-xs font-semibold text-slate-600">Applies To</label>
          <select name="scope" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="all" ${(existing?.scope || 'all') === 'all' ? 'selected' : ''}>All Services &amp; Parts</option>
            <option value="category" ${existing?.scope === 'category' ? 'selected' : ''}>Specific Category</option>
            <option value="kind" ${existing?.scope === 'kind' ? 'selected' : ''}>All Services or All Parts</option>
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-slate-600">Target Category / Kind</label>
          <select name="targetValue" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="">All / Not Applicable</option>
            <option value="service" ${existing?.targetValue === 'service' ? 'selected' : ''}>All Services (kind)</option>
            <option value="part" ${existing?.targetValue === 'part' ? 'selected' : ''}>All Spare Parts (kind)</option>
            ${catOptions}
          </select>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Start Date (Optional)</label><input name="startDate" type="date" value="${esc(existing?.startDate || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">End Date (Optional)</label><input name="endDate" type="date" value="${esc(existing?.endDate || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-amber-600 text-white font-bold">${isNew ? 'Publish Offer Live' : 'Update Offer'}</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const data = {
        title: String(fd.get('title')).trim(),
        offerType: String(fd.get('offerType') || 'pct'),
        value: Math.max(0, safeNum(fd.get('value'), 0)),
        comboPrice: Math.max(0, safeNum(fd.get('comboPrice'), 0)),
        scope: String(fd.get('scope') || 'all'),
        targetValue: String(fd.get('targetValue') || '').trim(),
        startDate: String(fd.get('startDate') || '').trim(),
        endDate: String(fd.get('endDate') || '').trim(),
        active: existing ? existing.active !== false : true
      };
      if (isNew) {
        const res = syncPushWithId('offers', data);
        state.offers[res.id] = res.payload;
      } else {
        state.offers[existing.id] = { ...existing, ...data };
        syncUpdate(`offers/${existing.id}`, data);
      }
      renderOffersManager();
      renderPosCatalog();
      showToast('Offer synced live to Customer Storefront!', 'success');
    }
  );
}

function openWashJobModal(prefill = null) {
  const preServiceId = String(prefill?.serviceId || '');
  const srvOptions = Object.values(state.services || {})
    .filter((s) => s && s.active !== false)
    .map((s) => `<option value="${esc(s.id)}" ${preServiceId === s.id ? 'selected' : ''}>${esc(s.name)} (${esc(s.durationMins || 45)}m)</option>`)
    .join('');
  const customPrefill =
    prefill?.serviceName && !preServiceId
      ? `<option value="CUSTOM:${esc(prefill.serviceName)}" selected>${esc(prefill.serviceName)}</option>`
      : '';

  openEntityModal(
    'Log Car Into Service Bay',
    `
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Vehicle Number *</label><input name="vehicleNumber" required placeholder="TS04XX1234" value="${esc(prefill?.vehicleNumber || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white uppercase" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Car Model</label><input name="carModel" placeholder="e.g., Hyundai Creta" value="${esc(prefill?.carModel || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Customer Name *</label><input name="customerName" required value="${esc(prefill?.customerName || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">WhatsApp Number *</label><input name="phone" type="tel" required value="${esc(prefill?.phone || '')}" placeholder="98480XXXXX" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="text-xs font-semibold text-slate-600">Service Selected *</label>
          <select name="serviceSelect" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="">Custom / Pick Below...</option>
            ${customPrefill}
            ${srvOptions}
            <option value="CUSTOM:Foam Wash">Foam Wash</option>
            <option value="CUSTOM:Full Wash">Full Wash</option>
            <option value="CUSTOM:Interior Detailing">Interior Detailing</option>
            <option value="CUSTOM:Polishing">Polishing</option>
            <option value="CUSTOM:Spare Fitment">Spare Fitment</option>
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-slate-600">Vehicle Body Type</label>
          <select name="vehicleType" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="Hatchback" ${prefill?.vehicleType === 'Hatchback' ? 'selected' : ''}>Hatchback</option>
            <option value="Sedan" ${prefill?.vehicleType === 'Sedan' ? 'selected' : ''}>Sedan</option>
            <option value="SUV" ${(prefill?.vehicleType || 'SUV') === 'SUV' ? 'selected' : ''}>SUV</option>
            <option value="Luxury" ${prefill?.vehicleType === 'Luxury' ? 'selected' : ''}>Luxury</option>
          </select>
        </div>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <div>
          <label class="text-xs font-semibold text-slate-600">Assigned Bay</label>
          <select name="bay" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white">
            <option value="Bay 1">Bay 1 (Foam)</option>
            <option value="Bay 2">Bay 2 (Wash)</option>
            <option value="Detail Bay">Detail Bay</option>
            <option value="PPF / Ceramic Bay">PPF / Ceramic</option>
          </select>
        </div>
        <div>
          <label class="text-xs font-semibold text-slate-600">Est. Duration (Mins)</label>
          <input name="estMins" type="number" min="10" required value="${esc(prefill?.estMins || 45)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" />
        </div>
        <div>
          <label class="text-xs font-semibold text-slate-600">Est. Amount (₹)</label>
          <input name="totalEstimate" type="number" min="0" value="${esc(prefill?.totalEstimate || 699)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-slate-300 bg-white" />
        </div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-700 text-white font-bold">Start Live Bay Tracker</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const selVal = String(fd.get('serviceSelect') || '');
      const vehicleType = String(fd.get('vehicleType') || 'SUV');
      let serviceId = '';
      let serviceName = 'Foam Wash';
      let estAmt = Math.max(0, safeNum(fd.get('totalEstimate'), 0));

      if (selVal.startsWith('CUSTOM:')) {
        serviceName = selVal.slice('CUSTOM:'.length);
      } else if (selVal && state.services[selVal]) {
        const srv = state.services[selVal];
        serviceId = srv.id;
        serviceName = srv.name;
        if (estAmt <= 0) estAmt = getServicePrice(srv, vehicleType);
      }

      const jobCode = generateCode('JOB');
      const jobData = {
        jobCode,
        bookingId: prefill?.bookingId || '',
        bookingCode: prefill?.bookingCode || '',
        vehicleNumber: String(fd.get('vehicleNumber') || '').trim().toUpperCase(),
        carModel: String(fd.get('carModel') || '').trim(),
        vehicleType,
        customerName: String(fd.get('customerName') || '').trim(),
        phone: String(fd.get('phone') || '').trim(),
        serviceId,
        serviceName,
        bay: String(fd.get('bay') || 'Bay 1'),
        estMins: Math.max(10, safeNum(fd.get('estMins'), 45)),
        startedAt: Date.now(),
        stageUpdatedAt: Date.now(),
        status: 'Queued',
        totalEstimate: estAmt,
        billed: false
      };

      const res = syncPushWithId('washJobs', jobData);
      state.washJobs[res.id] = res.payload;
      if (jobData.bookingId && state.bookings[jobData.bookingId]) {
        state.bookings[jobData.bookingId].status = 'Queued';
        syncUpdate(`bookings/${jobData.bookingId}`, { status: 'Queued' });
      }
      switchTab('bays');
      renderWashJobs();
      renderBookingsAndOrders();
      showToast(`Job ${jobCode} logged in ${jobData.bay}!`, 'success');
    }
  );
}

function openStockMovementModal(mode = 'IN') {
  const partOptions = Object.values(state.inventory || {})
    .map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (Current: ${esc(p.stockQty)})</option>`)
    .join('');

  if (!partOptions) {
    showToast('Add or seed spare parts in Catalog first.', 'warning');
    return;
  }

  const supOptions = Object.values(state.suppliers || {})
    .map((s) => `<option value="${esc(s.name)}">${esc(s.name)}</option>`)
    .join('');

  openEntityModal(
    mode === 'IN' ? 'Record Incoming Stock-In' : 'Record Manual Stock-Out',
    `
      <div><label class="text-xs font-semibold text-slate-600">Select Part *</label><select name="itemId" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white">${partOptions}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Quantity *</label><input name="qty" type="number" min="1" required value="5" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        ${
          mode === 'IN'
            ? '<div><label class="text-xs font-semibold text-slate-600">Purchase Unit Cost (₹)</label><input name="unitCost" type="number" min="0" value="0" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>'
            : `<div><label class="text-xs font-semibold text-slate-600">Stock-Out Reason *</label><select name="reason" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white"><option value="Workshop Consumption">Workshop Consumption</option><option value="Manual Usage">Manual Usage</option><option value="Damage">Damage</option><option value="Return">Supplier Return</option></select></div>`
        }
      </div>
      ${
        mode === 'IN'
          ? `<div class="grid grid-cols-2 gap-3">
              <div><label class="text-xs font-semibold text-slate-600">Supplier Name</label><select name="supplier" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white"><option value="">Direct / Walk-In</option>${supOptions}</select></div>
              <div><label class="text-xs font-semibold text-slate-600">Invoice Ref</label><input name="invoiceRef" placeholder="e.g., INV-412" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
            </div>`
          : ''
      }
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-slate-600">Date *</label><input name="date" type="date" required value="${esc(getTodayDateKey())}" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div><label class="text-xs font-semibold text-slate-600">Note</label><input name="note" placeholder="Optional details" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl ${mode === 'IN' ? 'bg-emerald-700' : 'bg-slate-900'} text-white font-bold">${mode === 'IN' ? 'Confirm Stock-In' : 'Confirm Stock-Out'}</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const itemId = String(fd.get('itemId'));
      const item = state.inventory[itemId];
      if (!item) return;
      const openingStock = Math.max(0, safeNum(item.stockQty, 0));
      const qty = Math.max(1, safeNum(fd.get('qty'), 1));
      const delta = mode === 'IN' ? qty : -qty;
      const closingStock = Math.max(0, openingStock + delta);
      const patch = { stockQty: closingStock };

      let unitCost = safeNum(item.costingPrice, 0);
      if (mode === 'IN') {
        const enteredCost = safeNum(fd.get('unitCost'), 0);
        if (enteredCost > 0) {
          unitCost = enteredCost;
          patch.costingPrice = enteredCost;
        }
      }

      state.inventory[itemId] = { ...item, ...patch };
      syncUpdate(`inventory/${itemId}`, patch);

      const supplierName = mode === 'IN' ? String(fd.get('supplier') || '').trim() : '';
      const invoiceRef = mode === 'IN' ? String(fd.get('invoiceRef') || '').trim() : '';
      const reason = mode === 'IN' ? 'Purchase Restock' : String(fd.get('reason') || 'Manual Stock-Out');
      const dateStr = String(fd.get('date') || getTodayDateKey());

      const logRes = syncPushWithId('stockLogs', {
        itemId,
        itemName: item.name,
        type: mode,
        qtyDelta: delta,
        openingStock,
        closingStock,
        unitCost,
        supplier: supplierName,
        invoiceRef,
        reason,
        date: dateStr,
        note: String(fd.get('note') || '').trim(),
        timestamp: Date.now()
      });
      state.stockLogs[logRes.id] = logRes.payload;
      recordAudit(`STOCK_${mode}`, 'STOCK', `${item.name}: ${delta >= 0 ? '+' : ''}${delta} units (${reason})`, openingStock, closingStock);
      renderStockSection();
      renderCatalogTables();
      renderPosCatalog();
      showToast(`Stock ${mode} recorded for ${item.name}.`, 'success');
    }
  );
}

function renderAll() {
  renderPosCatalog();
  renderPosCart();
  renderWashJobs();
  renderBookingsAndOrders();
  renderCatalogTables();
  renderAdminReviews();
  renderAuditInspector();
  renderStockSection();
  renderBillsHistory();
  renderExpensesSection();
  renderSettingsForm();
  if (state.activeTab === 'analytics') renderAnalytics();
}

// ---------------- EVENT BINDINGS ----------------
function bindEvents() {
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (img && img.tagName === 'IMG' && img.dataset.fallbackImg) {
        const fb = img.dataset.fallbackImg;
        img.removeAttribute('data-fallback-img');
        img.src = fb;
      }
    },
    true
  );

  document.getElementById('mobile-nav-toggle')?.addEventListener('click', toggleMobileSidebar);
  document.getElementById('mobile-sidebar-close')?.addEventListener('click', closeMobileSidebar);
  document.getElementById('mobile-sidebar-backdrop')?.addEventListener('click', closeMobileSidebar);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && window.innerWidth < 1024) closeMobileSidebar();
  });

  document.querySelectorAll('.admin-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('pos-search')?.addEventListener('input', (e) => {
    state.posSearch = e.target.value || '';
    renderPosCatalog();
  });

  // Barcode / SKU Enter-to-add in Counter POS
  document.getElementById('pos-search')?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const raw = (e.currentTarget.value || '').trim().toLowerCase();
    if (!raw) return;
    const matchedPart = Object.values(state.inventory || {}).find(
      (p) =>
        p &&
        p.active !== false &&
        safeNum(p.stockQty, 0) > 0 &&
        (String(p.sku || '').toLowerCase() === raw || String(p.barcode || '').toLowerCase() === raw)
    );
    if (matchedPart) {
      e.preventDefault();
      const pricing = computeEffectiveOfferPrice(matchedPart.sellingPrice, matchedPart, 'part', state.offers);
      const existing = state.posCart.find((l) => l.kind === 'part' && l.id === matchedPart.id);
      if (existing) {
        if (existing.qty >= safeNum(matchedPart.stockQty, 0)) {
          showToast(`Only ${matchedPart.stockQty} units in stock.`, 'warning');
          return;
        }
        existing.qty += 1;
      } else {
        state.posCart.push({
          id: matchedPart.id,
          kind: 'part',
          name: matchedPart.name,
          qty: 1,
          unitPrice: safeNum(matchedPart.sellingPrice, 0),
          itemDiscount: pricing.savings,
          unitCost: safeNum(matchedPart.costingPrice, 0)
        });
      }
      e.currentTarget.value = '';
      state.posSearch = '';
      renderPosCatalog();
      renderPosCart();
      showToast(`Scanned: ${matchedPart.name}`, 'success');
    }
  });

  document.getElementById('pos-import-job-btn')?.addEventListener('click', () => {
    const jobId = document.getElementById('pos-import-job-select')?.value;
    if (!jobId) {
      showToast('Select an active or completed wash job to import.', 'warning');
      return;
    }
    loadWashJobIntoPos(jobId);
  });

  document.querySelectorAll('.pos-filter-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.posFilter = btn.dataset.posFilter || 'all';
      renderPosCatalog();
    });
  });

  document.querySelectorAll('.pos-veh-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.posVehicle = btn.dataset.posVeh || 'SUV';
      renderPosCatalog();
    });
  });

  document.getElementById('pos-catalog-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pos-add]');
    if (!btn) return;
    const [kind, id] = btn.dataset.posAdd.split(':');
    if (kind === 'service' && state.services[id]) {
      const srv = state.services[id];
      const basePrice = getServicePrice(srv, state.posVehicle);
      const pricing = computeEffectiveOfferPrice(basePrice, srv, 'service', state.offers);
      state.posCart.push({
        id: srv.id,
        kind: 'service',
        name: `${srv.name} (${state.posVehicle})`,
        qty: 1,
        unitPrice: pricing.originalPrice,
        itemDiscount: pricing.savings,
        unitCost: Math.round(pricing.finalPrice * 0.25)
      });
    } else if (kind === 'part' && state.inventory[id]) {
      const item = state.inventory[id];
      const existing = state.posCart.find((l) => l.kind === 'part' && l.id === id);
      const maxStock = safeNum(item.stockQty, 0);
      const pricing = computeEffectiveOfferPrice(item.sellingPrice, item, 'part', state.offers);
      if (existing) {
        if (existing.qty >= maxStock) {
          showToast(`Only ${maxStock} units in stock.`, 'warning');
          return;
        }
        existing.qty += 1;
        existing.itemDiscount = pricing.savings * existing.qty;
      } else {
        state.posCart.push({
          id: item.id,
          kind: 'part',
          name: item.name,
          qty: 1,
          unitPrice: safeNum(item.sellingPrice, 0),
          itemDiscount: pricing.savings,
          unitCost: safeNum(item.costingPrice, 0)
        });
      }
    }
    renderPosCart();
  });

  document.getElementById('pos-custom-charge-btn')?.addEventListener('click', () => {
    openEntityModal(
      'Add Custom Labor / Part Charge',
      `
        <div><label class="text-xs font-semibold text-slate-600">Description *</label><input name="name" required placeholder="e.g., Custom Wiring / Alignment" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-xs font-semibold text-slate-600">Amount (₹) *</label><input name="price" type="number" min="1" required value="500" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
          <div><label class="text-xs font-semibold text-slate-600">Est. Cost (₹)</label><input name="cost" type="number" min="0" value="150" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-slate-900 text-white font-bold">Add to POS Bill</button>
      `,
      (form) => {
        const fd = new FormData(form);
        state.posCart.push({
          id: generateCode('CUS'),
          kind: 'custom',
          name: String(fd.get('name')).trim(),
          qty: 1,
          unitPrice: Math.max(0, safeNum(fd.get('price'), 0)),
          itemDiscount: 0,
          unitCost: Math.max(0, safeNum(fd.get('cost'), 0))
        });
        renderPosCart();
      }
    );
  });

  document.getElementById('pos-cart-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cart-op]');
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const op = btn.dataset.cartOp;
    const line = state.posCart[idx];
    if (!line) return;
    if (op === 'del') state.posCart.splice(idx, 1);
    else if (op === 'dec') {
      line.qty -= 1;
      if (line.qty <= 0) state.posCart.splice(idx, 1);
    } else if (op === 'inc') {
      if (line.kind === 'part' && state.inventory[line.id] && line.qty >= safeNum(state.inventory[line.id].stockQty, 0)) {
        showToast('Maximum available stock reached.', 'warning');
        return;
      }
      line.qty += 1;
    }
    renderPosCart();
  });

  document.getElementById('pos-cart-list')?.addEventListener('change', (e) => {
    const qtyInp = e.target.closest('[data-cart-qty]');
    const discInp = e.target.closest('[data-cart-disc]');
    if (qtyInp) {
      const idx = Number(qtyInp.dataset.cartQty);
      const line = state.posCart[idx];
      if (!line) return;
      let nextQty = Math.max(1, Math.round(safeNum(qtyInp.value, 1)));
      if (line.kind === 'part' && state.inventory[line.id]) {
        const maxStock = Math.max(1, safeNum(state.inventory[line.id].stockQty, 1));
        if (nextQty > maxStock) {
          nextQty = maxStock;
          showToast(`Capped at available stock (${maxStock}).`, 'warning');
        }
      }
      line.qty = nextQty;
      renderPosCart();
    } else if (discInp) {
      const idx = Number(discInp.dataset.cartDisc);
      const line = state.posCart[idx];
      if (!line) return;
      line.itemDiscount = Math.max(0, safeNum(discInp.value, 0));
      renderPosCart();
    }
  });

  ['pos-discount-val', 'pos-gst-toggle', 'pos-cash-given'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderPosCart);
    document.getElementById(id)?.addEventListener('change', renderPosCart);
  });

  document.getElementById('pos-discount-mode-btn')?.addEventListener('click', (e) => {
    state.posDiscountMode = state.posDiscountMode === 'rs' ? 'pct' : 'rs';
    e.currentTarget.textContent = state.posDiscountMode === 'rs' ? '₹' : '%';
    renderPosCart();
  });

  document.querySelectorAll('.pos-pay-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.posPaymentMode = btn.dataset.pay || 'Cash';
      renderPosCart();
    });
  });

  document.querySelectorAll('.pos-denom').forEach((btn) => {
    btn.addEventListener('click', () => {
      const inp = document.getElementById('pos-cash-given');
      if (inp) inp.value = String(safeNum(inp.value, 0) + safeNum(btn.dataset.denom, 0));
      renderPosCart();
    });
  });

  document.querySelectorAll('.pos-fmt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.posPrintFormat = btn.dataset.fmt || '80mm';
      renderPosCart();
    });
  });

  document.getElementById('pos-save-only-btn')?.addEventListener('click', () => finalizePosBill({ printAfterSave: false }));
  document.getElementById('pos-save-print-btn')?.addEventListener('click', () => finalizePosBill({ printAfterSave: true }));
  document.getElementById('pos-last-wa-btn')?.addEventListener('click', () => {
    if (state.lastBill) sendWhatsAppBill(state.lastBill);
  });

  // Live Service Bays / Active Jobs Events
  document.getElementById('add-wash-job-btn')?.addEventListener('click', () => openWashJobModal(null));
  document.getElementById('bay-search')?.addEventListener('input', (e) => {
    state.baySearch = e.target.value || '';
    renderWashJobs();
  });
  document.getElementById('clear-delivered-jobs-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Clear Delivered Bay Jobs?',
      message: 'Downloads a full JSON + Excel backup first, removes Delivered wash jobs from the board, and syncs to Firebase.',
      confirmLabel: 'Backup & Clear Delivered',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    const kept = {};
    Object.entries(state.washJobs || {}).forEach(([id, j]) => {
      if (j && normalizeWashStage(j.status) !== 'Delivered') kept[id] = j;
    });
    state.washJobs = kept;
    const res = await syncSet('washJobs', kept);
    recordAudit('WASH_JOB_DELETED', 'BOOKING', 'Cleared Delivered wash jobs after backup');
    renderWashJobs();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast(
      didCloudWriteBlock(res)
        ? 'Delivered jobs cleared locally (Firebase Rules blocked cloud sync).'
        : 'Backup saved & delivered bay jobs cleared.',
      didCloudWriteBlock(res) ? 'warning' : 'success'
    );
  });

  document.getElementById('clear-all-jobs-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: "Clear All / Today's Bay Wash Jobs?",
      message: 'Downloads a full backup first, then clears ALL Live Service Bay wash jobs (including Queued & Foam Wash In Progress) so you start fresh.',
      confirmLabel: 'Backup & Clear All Bays',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    state.washJobs = {};
    const res = await syncSet('washJobs', {});
    recordAudit('WASH_JOB_DELETED', 'BOOKING', 'Cleared all wash jobs from Live Service Bays after backup');
    renderWashJobs();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast(
      didCloudWriteBlock(res)
        ? 'All bay jobs cleared locally (Firebase Rules blocked cloud sync — sign in or paste Testing Rules JSON in Settings).'
        : 'Backup saved & all service bay jobs cleared.',
      didCloudWriteBlock(res) ? 'warning' : 'success'
    );
  });
  document.querySelectorAll('.bay-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bayFilter = btn.dataset.bayFilter || 'active';
      renderWashJobs();
    });
  });

  document.getElementById('admin-wash-jobs-grid')?.addEventListener('click', async (e) => {
    const stageBtn = e.target.closest('[data-job-set-stage]');
    const extendBtn = e.target.closest('[data-job-extend]');
    const posBtn = e.target.closest('[data-job-pos]');
    const delBtn = e.target.closest('[data-job-del]');

    if (stageBtn) {
      const [id, nextStage] = stageBtn.dataset.jobSetStage.split('::');
      const job = state.washJobs[id];
      if (!job) return;
      const normalizedJob = buildNormalizedWashJob(job, {
        status: nextStage,
        stageUpdatedAt: Date.now()
      });
      state.washJobs[id] = normalizedJob;
      const jobRes = await syncSet(`washJobs/${id}`, normalizedJob);

      const linkedBookingId =
        normalizedJob.bookingId && state.bookings[normalizedJob.bookingId]
          ? normalizedJob.bookingId
          : Object.keys(state.bookings || {}).find(
              (bid) => normalizedJob.bookingCode && state.bookings[bid]?.bookingCode === normalizedJob.bookingCode
            );
      if (linkedBookingId && state.bookings[linkedBookingId]) {
        const normalizedBkg = buildNormalizedBooking(state.bookings[linkedBookingId], { status: nextStage });
        state.bookings[linkedBookingId] = normalizedBkg;
        syncSet(`bookings/${linkedBookingId}`, normalizedBkg);
      }
      renderWashJobs();
      renderBookingsAndOrders();
      if (didCloudWriteBlock(jobRes)) {
        showToast(`${normalizedJob.vehicleNumber} moved locally to ${nextStage} (Firebase Rules blocked cloud sync).`, 'warning');
      } else {
        showToast(`${normalizedJob.vehicleNumber} moved to ${nextStage}`, 'success');
      }
    } else if (extendBtn) {
      const [id, minsStr] = extendBtn.dataset.jobExtend.split(':');
      const job = state.washJobs[id];
      if (!job) return;
      const addMins = safeNum(minsStr, 15);
      const normalizedJob = buildNormalizedWashJob(job, {
        estMins: Math.max(10, safeNum(job.estMins, 45) + addMins)
      });
      state.washJobs[id] = normalizedJob;
      await syncSet(`washJobs/${id}`, normalizedJob);
      renderWashJobs();
      showToast(`Extended ${normalizedJob.vehicleNumber} by +${addMins} mins.`, 'info');
    } else if (posBtn) {
      loadWashJobIntoPos(posBtn.dataset.jobPos);
    } else if (delBtn) {
      const id = delBtn.dataset.jobDel;
      const job = state.washJobs[id];
      const ok = await openConfirmModal({
        title: `Remove Job Card ${job?.vehicleNumber || ''}?`,
        message: 'Deleting a service bay job card requires Admin PIN authorization.',
        confirmLabel: 'Delete Job',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!ok) return;
      delete state.washJobs[id];
      const res = await syncRemove(`washJobs/${id}`);
      recordAudit('WASH_JOB_DELETED', 'BOOKING', `Deleted wash job ${job?.jobCode || id} (${job?.vehicleNumber || ''})`);
      renderWashJobs();
      if (state.activeTab === 'analytics') renderAnalytics();
      if (didCloudWriteBlock(res)) {
        showToast('Removed locally (Firebase Rules blocked cloud delete).', 'warning');
      }
    }
  });

  // Smart Image Upload inside Entity Modal
  const entityForm = document.getElementById('entity-modal-form');
  entityForm?.addEventListener('change', async (e) => {
    const presetSel = e.target.closest('select[data-preset-target]');
    if (presetSel && presetSel.value) {
      const urlInput = entityForm.querySelector(`[name="${presetSel.dataset.presetTarget}"]`);
      const prevImg = entityForm.querySelector('[data-modal-img-preview]');
      if (urlInput) urlInput.value = presetSel.value;
      if (prevImg) prevImg.src = sanitizeUrl(presetSel.value, 'pushpacarlogo.jpg');
      return;
    }

    const fileInp = e.target.closest('input[type="file"][data-upload-target]');
    if (!fileInp || !fileInp.files?.[0]) return;
    const file = fileInp.files[0];
    try {
      showToast('Processing & optimizing photo...', 'info');
      const result = await uploadImageSmart(file, 'Admin');
      const targetName = fileInp.dataset.uploadTarget;
      const urlInput = entityForm.querySelector(`[name="${targetName}"]`);
      const prevImg = entityForm.querySelector('[data-modal-img-preview]');
      if (urlInput) urlInput.value = result.url;
      if (prevImg) prevImg.src = result.url;
      showToast(result.storedOnServer ? 'Photo uploaded & saved to server!' : 'Photo compressed & ready to save!', 'success');
    } catch {
      showToast('Could not process that image file. Try a JPEG/PNG/WebP photo.', 'error');
    }
  });

  entityForm?.addEventListener('input', (e) => {
    const imgInp = e.target.closest('input[name="image"]');
    if (!imgInp) return;
    const prevImg = entityForm.querySelector('[data-modal-img-preview]');
    if (prevImg) prevImg.src = sanitizeUrl(imgInp.value, 'pushpacarlogo.jpg');
  });

  document.getElementById('pos-preview-btn')?.addEventListener('click', () => {
    const totals = computePosTotals();
    const previewBill = state.posCart.length
      ? {
          billNo: 'PREVIEW',
          customerName: document.getElementById('pos-cust-name')?.value.trim() || 'Walk-In Guest',
          phone: document.getElementById('pos-cust-phone')?.value.trim() || '',
          vehicleNumber: (document.getElementById('pos-cust-reg')?.value.trim() || '').toUpperCase(),
          items: state.posCart,
          ...totals,
          paymentMode: state.posPaymentMode,
          timestamp: Date.now()
        }
      : state.lastBill;

    if (!previewBill) {
      showToast('Add items to cart or save a bill first to preview.', 'warning');
      return;
    }
    const modal = document.getElementById('receipt-preview-modal');
    mountReceiptInto(document.getElementById('receipt-preview-body'), previewBill, state.posPrintFormat);
    mountReceiptInto(document.getElementById('print-stage'), previewBill, state.posPrintFormat);
    modal?.classList.remove('hidden');
  });

  document.getElementById('close-preview-modal')?.addEventListener('click', () => {
    document.getElementById('receipt-preview-modal')?.classList.add('hidden');
  });
  document.getElementById('modal-print-btn')?.addEventListener('click', () => window.print());
  document.getElementById('close-entity-modal')?.addEventListener('click', () => {
    document.getElementById('entity-modal')?.classList.add('hidden');
  });

  // Site Media Manager Events
  document.getElementById('site-media-editor-grid')?.addEventListener('change', async (e) => {
    const fileInp = e.target.closest('input[type="file"][data-site-media-upload]');
    if (!fileInp || !fileInp.files?.[0]) return;
    const key = fileInp.dataset.siteMediaUpload;
    try {
      showToast('Uploading storefront photo...', 'info');
      const result = await uploadImageSmart(fileInp.files[0], 'Admin');
      state.siteMedia[key] = result.url;
      syncUpdate('siteMedia', { [key]: result.url });
      renderSiteMediaEditor();
      renderSettingsForm();
      showToast('Storefront photo updated live!', 'success');
    } catch {
      showToast('Failed to process uploaded photo.', 'error');
    }
  });

  document.getElementById('site-media-editor-grid')?.addEventListener('input', (e) => {
    const inp = e.target.closest('[data-site-media-input]');
    if (!inp) return;
    const key = inp.dataset.siteMediaInput;
    const prev = document.getElementById(`media-prev-${key}`);
    if (prev) prev.src = sanitizeUrl(inp.value, 'pushpacarlogo.jpg');
  });

  document.getElementById('save-site-media-btn')?.addEventListener('click', () => {
    const patch = {};
    document.querySelectorAll('[data-site-media-input]').forEach((inp) => {
      const k = inp.dataset.siteMediaInput;
      patch[k] = inp.value.trim();
    });
    state.siteMedia = { ...state.siteMedia, ...patch };
    syncSet('siteMedia', state.siteMedia);
    renderSiteMediaEditor();
    renderSettingsForm();
    showToast('Storefront media synced to Customer site!', 'success');
  });

  // Analytics period & export
  document.querySelectorAll('.ana-period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.anaPeriod = btn.dataset.period || '30d';
      renderAnalytics();
    });
  });
  document.getElementById('ana-export-xlsx-btn')?.addEventListener('click', () => {
    exportWorkbookXlsx({ includeBills: true, includeInventory: true, filenamePrefix: 'pushpa-sales-report' });
    showToast('Excel (.xlsx) report downloaded.', 'success');
  });
  document.getElementById('ana-export-csv-btn')?.addEventListener('click', () => {
    exportBillsCsv();
    showToast('Sales CSV exported.', 'success');
  });
  document.getElementById('ana-clear-today-btn')?.addEventListener('click', () => clearDailyOrOpsScope('today_all'));
  document.getElementById('ana-clear-wash-bookings-btn')?.addEventListener('click', () => clearDailyOrOpsScope('wash_and_bookings'));
  document.getElementById('ana-clear-all-ops-btn')?.addEventListener('click', () => clearDailyOrOpsScope('all_ops'));
  document.getElementById('ana-import-json-btn')?.addEventListener('click', () => openJsonImportModal());

  // Bookings & Orders actions
  document.getElementById('bkg-search')?.addEventListener('input', (e) => {
    state.bkgSearch = e.target.value || '';
    renderBookingsAndOrders();
  });
  document.querySelectorAll('.bkg-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bkgFilter = btn.dataset.bkgFilter || 'all';
      renderBookingsAndOrders();
    });
  });

  async function clearBookingsBatch(scope) {
    const title =
      scope === 'daily'
        ? "Clear Today's Done Bookings?"
        : scope === 'daily_all'
          ? "Clear ALL Today's Bookings?"
          : 'Clear All Completed Bookings?';
    const message =
      scope === 'daily_all'
        ? "Downloads a backup first, clears ALL of today's bookings (including Booked / Foam Wash / In Bay), and updates Firebase."
        : 'Downloads a backup first, clears matching Ready/Delivered bookings, and updates Firebase immediately.';
    const ok = await openConfirmModal({
      title,
      message,
      confirmLabel: 'Backup & Clear',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    const todayCutoff = getPeriodCutoff('today');
    const todayKey = getTodayDateKey();
    const kept = {};
    Object.entries(state.bookings || {}).forEach(([id, b]) => {
      if (!b) return;
      const isToday = safeNum(b.createdAt, 0) >= todayCutoff || b.date === todayKey;
      if (scope === 'daily_all') {
        if (!isToday) kept[id] = b;
        return;
      }
      const st = normalizeWashStage(b.status);
      const isDone = st === 'Ready for Pickup' || st === 'Delivered';
      if (!isDone) {
        kept[id] = b;
        return;
      }
      if (scope === 'daily' && !isToday) {
        kept[id] = b;
      }
    });
    state.bookings = kept;
    const res = await syncSet('bookings', kept);
    recordAudit('BOOKING_DELETED', 'BOOKING', `Executed ${scope} booking clearance`);
    renderBookingsAndOrders();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast(
      didCloudWriteBlock(res)
        ? 'Bookings cleared locally (Firebase Rules blocked cloud sync).'
        : 'Backup saved & bookings cleared.',
      didCloudWriteBlock(res) ? 'warning' : 'success'
    );
  }

  document.getElementById('clear-daily-bookings-btn')?.addEventListener('click', () => clearBookingsBatch('daily'));
  document.getElementById('clear-all-today-bookings-btn')?.addEventListener('click', () => clearBookingsBatch('daily_all'));
  document.getElementById('clear-completed-bookings-btn')?.addEventListener('click', () => clearBookingsBatch('all'));

  document.getElementById('clear-completed-orders-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Clear Completed / Cancelled Orders?',
      message: 'Downloads backup first, keeps all Pending/Packing/Ready spare orders, and syncs to Firebase.',
      confirmLabel: 'Backup & Clear Orders',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    const kept = {};
    Object.entries(state.orders || {}).forEach(([id, o]) => {
      if (o && o.status !== 'Completed' && o.status !== 'Cancelled') kept[id] = o;
    });
    state.orders = kept;
    syncSet('orders', kept);
    recordAudit('ORDER_DELETED', 'ORDER', 'Cleared Completed/Cancelled spare parts orders');
    renderBookingsAndOrders();
    showToast('Completed orders cleared.', 'success');
  });

  document.getElementById('admin-bookings-list')?.addEventListener('click', async (e) => {
    const startJobBtn = e.target.closest('[data-bkg-start-job]');
    const stageBtn = e.target.closest('[data-bkg-stage]');
    const posBtn = e.target.closest('[data-bkg-pos]');
    const delBtn = e.target.closest('[data-bkg-del]');
    if (startJobBtn) {
      const b = state.bookings[startJobBtn.dataset.bkgStartJob];
      if (!b) return;
      openWashJobModal({
        bookingId: b.id,
        bookingCode: b.bookingCode,
        serviceId: (b.serviceIds || [])[0] || '',
        serviceName: (b.serviceNames || []).join(', '),
        vehicleNumber: b.vehicleNumber,
        carModel: b.vehicleModel,
        vehicleType: b.vehicleType,
        customerName: b.customerName,
        phone: b.phone,
        estMins: b.estMins || 45,
        totalEstimate: b.totalEstimate || 699
      });
    } else if (stageBtn) {
      const [id, nextStage] = stageBtn.dataset.bkgStage.split('::');
      const b = state.bookings[id];
      if (b) {
        const normalizedBkg = buildNormalizedBooking(b, { status: nextStage });
        state.bookings[id] = normalizedBkg;
        const bkgRes = await syncSet(`bookings/${id}`, normalizedBkg);
        Object.values(state.washJobs || {}).forEach((j) => {
          if (j && (j.bookingId === id || (normalizedBkg.bookingCode && j.bookingCode === normalizedBkg.bookingCode))) {
            const normalizedJob = buildNormalizedWashJob(j, { status: nextStage, stageUpdatedAt: Date.now() });
            state.washJobs[j.id] = normalizedJob;
            syncSet(`washJobs/${j.id}`, normalizedJob);
          }
        });
        renderBookingsAndOrders();
        renderWashJobs();
        showToast(
          didCloudWriteBlock(bkgRes)
            ? `Booking ${normalizedBkg.bookingCode || ''} moved locally to ${nextStage} (Firebase Rules blocked cloud sync).`
            : `Booking ${normalizedBkg.bookingCode || ''} moved to ${nextStage}`,
          didCloudWriteBlock(bkgRes) ? 'warning' : 'success'
        );
      }
    } else if (delBtn) {
      const id = delBtn.dataset.bkgDel;
      const b = state.bookings[id];
      if (!b) return;
      const ok = await openConfirmModal({
        title: `Delete Booking ${b.bookingCode || ''}?`,
        message: `Permanently delete booking for ${b.customerName} (${b.vehicleNumber})? Enter Admin PIN to authorize.`,
        confirmLabel: 'Delete Booking',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!ok) return;
      delete state.bookings[id];
      syncRemove(`bookings/${id}`);
      recordAudit('BOOKING_DELETED', 'BOOKING', `Deleted booking ${b.bookingCode || id} (${b.vehicleNumber || ''})`);
      renderBookingsAndOrders();
      showToast('Booking deleted.', 'warning');
    } else if (posBtn) {
      const b = state.bookings[posBtn.dataset.bkgPos];
      if (!b) return;
      state.posVehicle = b.vehicleType || 'SUV';
      if (document.getElementById('pos-cust-name')) document.getElementById('pos-cust-name').value = b.customerName || '';
      if (document.getElementById('pos-cust-phone')) document.getElementById('pos-cust-phone').value = b.phone || '';
      if (document.getElementById('pos-cust-reg')) document.getElementById('pos-cust-reg').value = b.vehicleNumber || '';
      (b.serviceIds || []).forEach((sid) => {
        const srv = state.services[sid];
        if (srv) {
          const base = getServicePrice(srv, state.posVehicle);
          const pricing = computeEffectiveOfferPrice(base, srv, 'service', state.offers);
          state.posCart.push({
            id: srv.id,
            kind: 'service',
            name: `${srv.name} (${state.posVehicle})`,
            qty: 1,
            unitPrice: pricing.originalPrice,
            itemDiscount: pricing.savings,
            unitCost: Math.round(pricing.finalPrice * 0.25)
          });
        }
      });
      switchTab('pos');
      renderPosCatalog();
      renderPosCart();
      showToast(`Loaded ${b.bookingCode} into Counter POS.`, 'success');
    }
  });

  const lockPicker = document.getElementById('lock-date-picker');
  if (lockPicker) {
    lockPicker.value = state.lockDate;
    lockPicker.addEventListener('change', (e) => {
      state.lockDate = e.target.value || getTodayDateKey();
      renderBookingsAndOrders();
    });
  }

  document.getElementById('admin-slot-locks-grid')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-lock]');
    if (!btn) return;
    const slotKey = btn.dataset.toggleLock;
    const current = Boolean(state.slotLocks?.[state.lockDate]?.[slotKey]?.blocked);
    const nextBlocked = !current;
    if (!state.slotLocks[state.lockDate]) state.slotLocks[state.lockDate] = {};
    state.slotLocks[state.lockDate][slotKey] = { blocked: nextBlocked };
    syncSet(`slotLocks/${state.lockDate}/${slotKey}`, { blocked: nextBlocked });
    renderBookingsAndOrders();
  });

  document.getElementById('admin-orders-list')?.addEventListener('change', (e) => {
    const sel = e.target.closest('[data-order-status]');
    if (!sel) return;
    const id = sel.dataset.orderStatus;
    const nextStatus = sel.value || 'Pending Confirmation';
    if (state.orders[id]) {
      state.orders[id].status = nextStatus;
      syncUpdate(`orders/${id}`, { status: nextStatus });
      renderBookingsAndOrders();
      showToast(`Order updated to ${nextStatus}`, 'success');
    }
  });

  document.getElementById('admin-orders-list')?.addEventListener('click', async (e) => {
    const posBtn = e.target.closest('[data-order-pos]');
    const delBtn = e.target.closest('[data-order-del]');
    if (posBtn) {
      const o = state.orders[posBtn.dataset.orderPos];
      if (!o) return;
      if (document.getElementById('pos-cust-name')) document.getElementById('pos-cust-name').value = o.customerName || '';
      if (document.getElementById('pos-cust-phone')) document.getElementById('pos-cust-phone').value = o.phone || '';
      (o.items || []).forEach((it) => {
        state.posCart.push({ id: it.id, kind: 'part', name: it.name, qty: it.qty, unitPrice: it.unitPrice, itemDiscount: 0, unitCost: it.unitCost || 0 });
      });
      switchTab('pos');
      renderPosCart();
    } else if (delBtn) {
      const id = delBtn.dataset.orderDel;
      const o = state.orders[id];
      if (!o) return;
      const ok = await openConfirmModal({
        title: `Delete Order ${o.orderCode || ''}?`,
        message: `Remove spare parts order for ${o.customerName}? Enter Admin PIN to authorize.`,
        confirmLabel: 'Delete Order',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!ok) return;
      delete state.orders[id];
      syncRemove(`orders/${id}`);
      recordAudit('ORDER_DELETED', 'ORDER', `Deleted spare order ${o.orderCode || id}`);
      renderBookingsAndOrders();
      showToast('Order deleted.', 'warning');
    }
  });

  // Catalog CRUD, Offers, Excel Exports & Inline Rate Editing
  document.getElementById('export-inv-xlsx-btn')?.addEventListener('click', () => {
    exportWorkbookXlsx({ includeBills: false, includeInventory: true, filenamePrefix: 'pushpa-inventory-stock' });
    showToast('Inventory Stock .xlsx downloaded.', 'success');
  });
  document.getElementById('export-inv-csv-btn')?.addEventListener('click', () => {
    exportInventoryCsv();
    showToast('Inventory Stock CSV downloaded.', 'success');
  });

  document.getElementById('seed-catalog-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Reset / Seed Pushpa Car Gallery Catalog?',
      message: 'This populates the default Khammam wash/detailing services, spare parts, offers, live bay jobs, suppliers, and demo activity.',
      confirmLabel: 'Seed Catalog',
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    const payload = await buildSeedPayload();
    Object.entries(payload).forEach(([node, val]) => {
      state[node] = val;
      syncSet(node, val);
    });
    renderAll();
    showToast('Pushpa Car Gallery default catalog seeded!', 'success');
  });

  document.getElementById('add-offer-btn')?.addEventListener('click', () => openOfferModal(null));
  document.getElementById('add-service-btn')?.addEventListener('click', () => openServiceModal(null));
  document.getElementById('add-part-btn')?.addEventListener('click', () => openPartModal(null));

  document.getElementById('offers-manager-grid')?.addEventListener('click', async (e) => {
    const tog = e.target.closest('[data-toggle-offer]');
    const edit = e.target.closest('[data-edit-offer]');
    const del = e.target.closest('[data-del-offer]');
    if (tog) {
      const o = state.offers[tog.dataset.toggleOffer];
      if (o) {
        o.active = o.active === false;
        syncUpdate(`offers/${o.id}`, { active: o.active });
        renderOffersManager();
        renderPosCatalog();
      }
    } else if (edit) {
      openOfferModal(state.offers[edit.dataset.editOffer]);
    } else if (del) {
      const id = del.dataset.delOffer;
      const o = state.offers[id];
      const ok = await openConfirmModal({
        title: 'Delete Promo Offer?',
        message: 'Removing this promo requires Admin PIN authorization.',
        confirmLabel: 'Delete Offer',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!ok) return;
      delete state.offers[id];
      syncRemove(`offers/${id}`);
      recordAudit('OFFER_DELETED', 'CATALOG', `Deleted promo offer ${o?.title || id}`);
      renderOffersManager();
      renderPosCatalog();
    }
  });

  document.getElementById('tab-catalog')?.addEventListener('change', async (e) => {
    const quickPhoto = e.target.closest('input[type="file"][data-quick-photo]');
    if (quickPhoto && quickPhoto.files?.[0]) {
      const [node, id] = quickPhoto.dataset.quickPhoto.split(':');
      const target = node === 'services' ? state.services[id] : state.inventory[id];
      if (!target) return;
      try {
        showToast('Uploading new photo...', 'info');
        const result = await uploadImageSmart(quickPhoto.files[0], 'Admin');
        target.image = result.url;
        syncUpdate(`${node}/${id}`, { image: result.url });
        renderCatalogTables();
        showToast(`Photo updated live for ${target.name}!`, 'success');
      } catch {
        showToast('Failed to process uploaded image.', 'error');
      }
      return;
    }

    const srvPriceInp = e.target.closest('[data-inline-srv-price]');
    if (srvPriceInp) {
      const [id, tier] = srvPriceInp.dataset.inlineSrvPrice.split(':');
      const srv = state.services[id];
      if (!srv) return;
      const newVal = Math.max(0, safeNum(srvPriceInp.value, 0));
      if (!srv.prices) srv.prices = {};
      srv.prices[tier] = newVal;
      syncUpdate(`services/${id}/prices`, { [tier]: newVal });
      renderPosCatalog();
      showToast(`Updated ${srv.name} ${tier} rate to ${formatINR(newVal)}.`, 'success');
      return;
    }

    const srvDiscType = e.target.closest('[data-inline-srv-disc-type]');
    if (srvDiscType) {
      const id = srvDiscType.dataset.inlineSrvDiscType;
      const srv = state.services[id];
      if (!srv) return;
      srv.discountType = srvDiscType.value;
      syncUpdate(`services/${id}`, { discountType: srv.discountType });
      renderPosCatalog();
      showToast(`Updated ${srv.name} offer type.`, 'success');
      return;
    }

    const srvDiscVal = e.target.closest('[data-inline-srv-disc-val]');
    if (srvDiscVal) {
      const id = srvDiscVal.dataset.inlineSrvDiscVal;
      const srv = state.services[id];
      if (!srv) return;
      srv.discountValue = Math.max(0, safeNum(srvDiscVal.value, 0));
      syncUpdate(`services/${id}`, { discountValue: srv.discountValue });
      renderPosCatalog();
      showToast(`Updated ${srv.name} offer value.`, 'success');
      return;
    }

    const partDiscType = e.target.closest('[data-inline-part-disc-type]');
    if (partDiscType) {
      const id = partDiscType.dataset.inlinePartDiscType;
      const part = state.inventory[id];
      if (!part) return;
      part.discountType = partDiscType.value;
      syncUpdate(`inventory/${id}`, { discountType: part.discountType });
      renderCatalogTables();
      renderPosCatalog();
      showToast(`Updated ${part.name} offer type.`, 'success');
      return;
    }

    const partInp = e.target.closest('[data-inline-part]');
    if (partInp) {
      const [id, field] = partInp.dataset.inlinePart.split(':');
      const part = state.inventory[id];
      if (!part) return;
      const val = Math.max(0, safeNum(partInp.value, 0));
      part[field] = val;
      syncUpdate(`inventory/${id}`, { [field]: val });
      renderCatalogTables();
      renderPosCatalog();
      renderStockSection();
      showToast(`Updated ${part.name} ${field} live.`, 'success');
    }
  });

  document.getElementById('catalog-services-table')?.addEventListener('click', async (e) => {
    const toggle = e.target.closest('[data-toggle-srv]');
    const edit = e.target.closest('[data-edit-srv]');
    const del = e.target.closest('[data-del-srv]');
    if (toggle) {
      const s = state.services[toggle.dataset.toggleSrv];
      if (s) {
        s.active = s.active === false;
        syncUpdate(`services/${s.id}`, { active: s.active });
        renderCatalogTables();
        renderPosCatalog();
      }
    } else if (edit) {
      openServiceModal(state.services[edit.dataset.editSrv]);
    } else if (del) {
      const id = del.dataset.delSrv;
      const s = state.services[id];
      const ok = await openConfirmModal({
        title: 'Delete Service?',
        message: 'This service will be removed from both Customer and POS catalogs. Enter Admin PIN to authorize.',
        confirmLabel: 'Delete Service',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (ok) {
        delete state.services[id];
        syncRemove(`services/${id}`);
        recordAudit('SERVICE_DELETED', 'CATALOG', `Deleted service ${s?.name || id}`);
        renderCatalogTables();
        renderPosCatalog();
      }
    }
  });

  document.getElementById('catalog-parts-table')?.addEventListener('click', async (e) => {
    const toggle = e.target.closest('[data-toggle-part]');
    const edit = e.target.closest('[data-edit-part]');
    const del = e.target.closest('[data-del-part]');
    if (toggle) {
      const p = state.inventory[toggle.dataset.togglePart];
      if (p) {
        p.active = p.active === false;
        syncUpdate(`inventory/${p.id}`, { active: p.active });
        renderCatalogTables();
        renderPosCatalog();
      }
    } else if (edit) {
      openPartModal(state.inventory[edit.dataset.editPart]);
    } else if (del) {
      const id = del.dataset.delPart;
      const p = state.inventory[id];
      const ok = await openConfirmModal({
        title: 'Delete Spare Part?',
        message: 'Remove this spare part permanently from inventory? Enter Admin PIN to authorize.',
        confirmLabel: 'Delete Part',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (ok) {
        delete state.inventory[id];
        syncRemove(`inventory/${id}`);
        recordAudit('PART_DELETED', 'CATALOG', `Deleted spare part ${p?.name || id}`);
        renderCatalogTables();
        renderPosCatalog();
      }
    }
  });

  // Reviews & Unlimited Generator Events
  document.getElementById('adm-save-google-url-btn')?.addEventListener('click', () => {
    const val = document.getElementById('adm-google-url')?.value.trim() || SHOP_INFO.googleReviewUrl;
    const clean = sanitizeUrl(val, SHOP_INFO.googleReviewUrl);
    state.siteMedia.googleReviewUrl = clean;
    state.settings.googleReviewUrl = clean;
    syncUpdate('siteMedia', { googleReviewUrl: clean });
    syncUpdate('settings', { googleReviewUrl: clean });
    showToast('Google Review URL saved!', 'success');
  });

  document.getElementById('rev-instant-random-admin-btn')?.addEventListener('click', () => {
    const cat = document.getElementById('rev-gen-cat')?.value || 'All';
    instantRandomGoogleReview(state.reviews, getGoogleReviewUrl(), { category: cat });
  });

  document.getElementById('rev-open-google-direct-btn')?.addEventListener('click', () => {
    copyAndOpenGoogleReview('', getGoogleReviewUrl());
  });

  document.getElementById('rev-print-standee-btn')?.addEventListener('click', () => {
    const html = buildGoogleStandeeHtml();
    const previewBody = document.getElementById('receipt-preview-body');
    const printStage = document.getElementById('print-stage');
    if (previewBody) {
      previewBody.innerHTML = html;
      const qr = previewBody.querySelector('[data-standee-qr]');
      if (qr) renderQrCode(qr, getGoogleReviewUrl(), 180, '#0f172a');
    }
    if (printStage) {
      printStage.innerHTML = html;
      const qr = printStage.querySelector('[data-standee-qr]');
      if (qr) renderQrCode(qr, getGoogleReviewUrl(), 180, '#0f172a');
    }
    document.getElementById('receipt-preview-modal')?.classList.remove('hidden');
  });

  document.getElementById('rev-req-customer-select')?.addEventListener('change', (e) => {
    const val = e.currentTarget.value;
    if (!val) return;
    const [name, phone] = val.split('::');
    const nameEl = document.getElementById('rev-req-name');
    const phoneEl = document.getElementById('rev-req-phone');
    if (nameEl) nameEl.value = name || '';
    if (phoneEl) phoneEl.value = phone || '';
  });

  document.getElementById('rev-send-wa-invite-btn')?.addEventListener('click', () => {
    const name = document.getElementById('rev-req-name')?.value.trim() || 'Valued Guest';
    const phone = document.getElementById('rev-req-phone')?.value.trim() || '';
    if (!phone) {
      showToast('Enter customer WhatsApp number to send a review invite.', 'warning');
      return;
    }
    const sample = generateReviewCommentsLocal({ count: 1, customerName: name })[0]?.text || '';
    const msg = [
      `Hello ${name}! Thank you for visiting *Pushpa Car Gallery, Khammam*.`,
      `We would love your 5★ feedback on Google! Tap this link to rate us in 10 seconds:`,
      getGoogleReviewUrl(),
      sample ? `\nQuick draft you can copy & paste:\n"${sample}"` : ''
    ].join('\n');
    window.open(buildWhatsAppUrl(phone, msg), '_blank', 'noopener,noreferrer');
  });

  document.querySelectorAll('.rev-adm-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewsAdmFilter = btn.dataset.revAdmFilter || 'all';
      renderAdminReviews();
    });
  });

  document.getElementById('gen-rev-btn')?.addEventListener('click', () => generateUnlimitedReviewsBatch());
  document.getElementById('gen-rev-more-btn')?.addEventListener('click', () => generateUnlimitedReviewsBatch(15));

  document.getElementById('admin-reviews-search')?.addEventListener('input', (e) => {
    state.reviewsSearch = e.target.value || '';
    renderAdminReviews();
  });

  document.getElementById('admin-reviews-pub-all-btn')?.addEventListener('click', () => {
    Object.values(state.reviews || {}).forEach((r) => {
      if (r && r.published === false) {
        r.published = true;
        syncUpdate(`reviews/${r.id}`, { published: true });
      }
    });
    renderAdminReviews();
    showToast('All backend comments published to Customer site.', 'success');
  });

  document.getElementById('export-reviews-xlsx-btn')?.addEventListener('click', () => {
    const rows = Object.values(state.reviews || {}).map((r) => ({
      ID: r.id,
      Author: r.author || '',
      Vehicle: r.vehicle || '',
      Category: r.category || '',
      Rating: r.rating || 5,
      Published: r.published !== false ? 'Yes' : 'No',
      Comment: r.text || ''
    }));
    if (typeof window.XLSX === 'object' && window.XLSX?.utils) {
      const wb = window.XLSX.utils.book_new();
      const ws = window.XLSX.utils.json_to_sheet(rows.length ? rows : [{ Info: 'No Reviews Yet' }]);
      window.XLSX.utils.book_append_sheet(wb, ws, 'Google Reviews');
      window.XLSX.writeFile(wb, `pushpa-reviews-${getTodayDateKey()}.xlsx`);
      showToast('Reviews exported to Excel (.xlsx).', 'success');
    } else {
      downloadTextFile(`pushpa-reviews-${getTodayDateKey()}.csv`, rowsToCsv(rows), 'text/csv;charset=utf-8');
      showToast('Reviews exported to CSV.', 'success');
    }
  });

  document.getElementById('export-reviews-csv-btn')?.addEventListener('click', () => {
    const header = ['ID', 'Author', 'Vehicle', 'Category', 'Rating', 'Published', 'Comment'];
    const rows = Object.values(state.reviews || {}).map((r) => [
      r.id,
      r.author || '',
      r.vehicle || '',
      r.category || '',
      r.rating || 5,
      r.published !== false ? 'Yes' : 'No',
      r.text || ''
    ]);
    const csv = [header, ...rows].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadTextFile(`pushpa-reviews-${getTodayDateKey()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Reviews exported to CSV.', 'success');
  });

  document.getElementById('admin-reviews-list')?.addEventListener('change', (e) => {
    const ta = e.target.closest('[data-edit-rev-text]');
    if (!ta) return;
    const id = ta.dataset.editRevText;
    if (state.reviews[id]) {
      state.reviews[id].text = ta.value.trim();
      syncUpdate(`reviews/${id}`, { text: state.reviews[id].text });
      showToast('Comment updated.', 'success');
    }
  });

  document.getElementById('admin-reviews-list')?.addEventListener('click', async (e) => {
    const gBtn = e.target.closest('[data-rev-google]');
    const waBtn = e.target.closest('[data-rev-wa]');
    const togBtn = e.target.closest('[data-rev-toggle]');
    const delBtn = e.target.closest('[data-rev-del]');

    if (gBtn) {
      const r = state.reviews[gBtn.dataset.revGoogle];
      if (!r) return;
      copyAndOpenGoogleReview(r.text, getGoogleReviewUrl());
    } else if (waBtn) {
      const r = state.reviews[waBtn.dataset.revWa];
      if (!r) return;
      const msg = `Thank you for visiting Pushpa Car Gallery, Khammam! Tap to review us on Google in 1 click: ${getGoogleReviewUrl()}\n\nSuggested comment:\n"${r.text}"`;
      window.open(buildWhatsAppUrl(SHOP_INFO.phoneDigits, msg), '_blank', 'noopener,noreferrer');
    } else if (togBtn) {
      const id = togBtn.dataset.revToggle;
      const r = state.reviews[id];
      if (!r) return;
      r.published = r.published === false;
      syncUpdate(`reviews/${id}`, { published: r.published });
      renderAdminReviews();
    } else if (delBtn) {
      const id = delBtn.dataset.revDel;
      const ok = await openConfirmModal({
        title: 'Delete Review?',
        message: 'Deleting this review requires Admin PIN authorization.',
        confirmLabel: 'Delete Review',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!ok) return;
      delete state.reviews[id];
      syncRemove(`reviews/${id}`);
      renderAdminReviews();
    }
  });

  // Audit Inspector Events
  document.getElementById('audit-category-pills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-audit-cat]');
    if (!btn) return;
    state.auditCategory = btn.dataset.auditCat;
    renderAuditInspector();
  });

  document.getElementById('audit-search-input')?.addEventListener('input', (e) => {
    state.auditSearch = e.target.value || '';
    renderAuditInspector();
  });

  document.getElementById('audit-export-csv-btn')?.addEventListener('click', () => {
    const entries = getMergedAuditEntries();
    const header = ['Timestamp', 'Category', 'Action', 'Actor', 'Detail', 'Before', 'After'];
    const rows = entries.map((a) => [
      formatDateTime(a.timestamp),
      a.category || 'SYSTEM',
      a.action,
      a.actor || 'Admin',
      a.detail || '',
      a.before ?? '',
      a.after ?? ''
    ]);
    const csv = [header, ...rows].map((row) => row.map((v) => `"${String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadTextFile(`pushpa-audit-trail-${getTodayDateKey()}.csv`, csv, 'text/csv;charset=utf-8');
    showToast('Audit trail CSV downloaded.', 'success');
  });

  document.getElementById('audit-export-json-btn')?.addEventListener('click', () => {
    downloadTextFile(`pushpa-audit-trail-${getTodayDateKey()}.json`, JSON.stringify(getMergedAuditEntries(), null, 2), 'application/json');
    showToast('Audit trail JSON downloaded.', 'success');
  });

  document.getElementById('clear-audit-logs-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Clear Audit Log History?',
      message: 'Downloads JSON backup first, then clears the Admin Audit Log on Firebase. Requires Admin PIN.',
      confirmLabel: 'Backup & Clear Audit',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadTextFile(`pushpa-audit-trail-${getTodayDateKey()}.json`, JSON.stringify(getMergedAuditEntries(), null, 2), 'application/json');
    safeStorage.remove('pcg_audit_log_v1');
    state.auditLogs = {};
    syncSet('auditLogs', {});
    renderAuditInspector();
    showToast('Audit log backed up and cleared.', 'warning');
  });

  // Stock & Suppliers
  document.getElementById('open-stock-in-btn')?.addEventListener('click', () => openStockMovementModal('IN'));
  document.getElementById('open-stock-out-btn')?.addEventListener('click', () => openStockMovementModal('OUT'));
  document.getElementById('add-supplier-btn')?.addEventListener('click', () => {
    openEntityModal(
      'Add Spare Parts Supplier',
      `
        <div><label class="text-xs font-semibold text-slate-600">Company Name *</label><input name="name" required class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-xs font-semibold text-slate-600">Contact Person</label><input name="contact" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
          <div><label class="text-xs font-semibold text-slate-600">Phone *</label><input name="phone" required class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-xs font-semibold text-slate-600">City</label><input name="city" value="Hyderabad" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
          <div><label class="text-xs font-semibold text-slate-600">Categories</label><input name="categories" class="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 bg-white" /></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-emerald-700 text-white font-bold">Save Supplier</button>
      `,
      (form) => {
        const fd = new FormData(form);
        const res = syncPushWithId('suppliers', {
          name: String(fd.get('name')).trim(),
          contact: String(fd.get('contact') || '').trim(),
          phone: String(fd.get('phone')).trim(),
          city: String(fd.get('city') || '').trim(),
          categories: String(fd.get('categories') || '').trim()
        });
        state.suppliers[res.id] = res.payload;
        renderStockSection();
        showToast('Supplier saved.', 'success');
      }
    );
  });

  document.querySelectorAll('.log-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.logTypeFilter = btn.dataset.logType || 'ALL';
      renderStockSection();
    });
  });
  document.getElementById('log-search-input')?.addEventListener('input', (e) => {
    state.logSearch = e.target.value || '';
    renderStockSection();
  });

  // Bills, Khata Settlement, Excel Export & Safe Clearance
  document.getElementById('bills-search')?.addEventListener('input', (e) => {
    state.billsSearch = e.target.value || '';
    renderBillsHistory();
  });
  document.getElementById('export-xlsx-btn')?.addEventListener('click', () => {
    exportWorkbookXlsx({ includeBills: true, includeInventory: true, filenamePrefix: 'pushpa-bills-and-stock' });
    showToast('Excel (.xlsx) workbook exported.', 'success');
  });
  document.getElementById('export-csv-btn')?.addEventListener('click', () => {
    exportBillsCsv();
    showToast('Sales CSV exported.', 'success');
  });
  document.getElementById('export-json-btn')?.addEventListener('click', () => {
    downloadFullBackups();
    showToast('Excel + JSON backups downloaded.', 'success');
  });
  document.getElementById('import-json-btn')?.addEventListener('click', () => openJsonImportModal());
  document.getElementById('settings-import-json-btn')?.addEventListener('click', () => openJsonImportModal());

  async function executeSafeClearance(scope = 'monthly') {
    const label = scope === 'daily' ? "Today's Settled Bills" : 'All Settled Bills (Monthly Clearance)';
    const ok = await openConfirmModal({
      title: `Safe Data Clearance: ${label}`,
      message:
        'Before clearing, a full Excel (.xlsx) + JSON backup will download automatically. All unpaid Pending/Khata credit records will be preserved safely.',
      confirmLabel: 'Download Backup & Clear Settled',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;

    downloadFullBackups();
    const todayCutoff = getPeriodCutoff('today');
    const preservedBills = {};

    Object.entries(state.bills || {}).forEach(([id, b]) => {
      if (!b) return;
      const isUnpaidKhata = !b.voided && b.paymentMode === 'Pending/Khata' && !b.khataSettled;
      if (isUnpaidKhata) {
        preservedBills[id] = b;
        return;
      }
      if (scope === 'daily' && safeNum(b.timestamp, 0) < todayCutoff) {
        preservedBills[id] = b;
      }
    });

    state.bills = preservedBills;
    syncSet('bills', preservedBills);
    if (scope === 'monthly') {
      state.stockLogs = {};
      syncSet('stockLogs', {});
    }
    recordAudit('DATA_CLEARANCE', 'POS_BILL', `PIN-verified ${scope} clearance executed (unpaid Khata preserved)`);
    renderBillsHistory();
    renderStockSection();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast('Backup downloaded & settled records cleared (Khata preserved).', 'success');
  }

  document.getElementById('clear-daily-bills-btn')?.addEventListener('click', () => executeSafeClearance('daily'));
  document.getElementById('clear-bills-btn')?.addEventListener('click', () => executeSafeClearance('monthly'));

  document.getElementById('khata-summary-banner')?.addEventListener('click', (e) => {
    const settleBtn = e.target.closest('[data-khata-settle]');
    if (!settleBtn) return;
    const id = settleBtn.dataset.khataSettle;
    const b = state.bills[id];
    if (!b) return;
    b.khataSettled = true;
    syncUpdate(`bills/${id}`, { khataSettled: true });
    recordAudit('KHATA_SETTLED', 'POS_BILL', `Marked Khata bill ${b.billNo} (${formatINR(b.grandTotal)}) as Paid`);
    renderBillsHistory();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast(`Marked ${b.billNo} as settled!`, 'success');
  });

  document.getElementById('bills-history-list')?.addEventListener('click', async (e) => {
    const reprint = e.target.closest('[data-bill-reprint]');
    const wa = e.target.closest('[data-bill-wa]');
    const voidBtn = e.target.closest('[data-bill-void]');
    if (reprint) {
      const b = state.bills[reprint.dataset.billReprint];
      if (!b) return;
      mountReceiptInto(document.getElementById('receipt-preview-body'), b, state.posPrintFormat);
      mountReceiptInto(document.getElementById('print-stage'), b, state.posPrintFormat);
      document.getElementById('receipt-preview-modal')?.classList.remove('hidden');
    } else if (wa) {
      const b = state.bills[wa.dataset.billWa];
      if (b) sendWhatsAppBill(b);
    } else if (voidBtn) {
      const b = state.bills[voidBtn.dataset.billVoid];
      if (!b || b.voided) return;
      const ok = await openConfirmModal({
        title: `Void Invoice ${b.billNo}?`,
        message: 'Voiding restores deducted spare part stock back into inventory and requires Admin PIN authorization.',
        confirmLabel: 'Void & Restore Stock',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!ok) return;
      b.voided = true;
      syncUpdate(`bills/${b.id}`, { voided: true });
      (b.items || []).forEach((it) => {
        if (it.kind === 'part' && state.inventory[it.id]) {
          const item = state.inventory[it.id];
          const openingStock = Math.max(0, safeNum(item.stockQty, 0));
          const restoreQty = Math.max(1, safeNum(it.qty, 1));
          const closingStock = openingStock + restoreQty;
          item.stockQty = closingStock;
          syncUpdate(`inventory/${it.id}`, { stockQty: closingStock });

          const logRes = syncPushWithId('stockLogs', {
            itemId: it.id,
            itemName: item.name,
            type: 'VOID_RESTORE',
            qtyDelta: restoreQty,
            openingStock,
            closingStock,
            unitCost: safeNum(item.costingPrice, 0),
            supplier: '',
            invoiceRef: b.billNo,
            reason: 'Voided Bill Stock Restore',
            note: `Voided ${b.billNo}`,
            timestamp: Date.now()
          });
          state.stockLogs[logRes.id] = logRes.payload;
        }
      });
      recordAudit('BILL_VOIDED', 'POS_BILL', `${b.billNo} voided with stock restoration`);
      renderBillsHistory();
      renderPosCatalog();
      renderStockSection();
      showToast(`Voided ${b.billNo} and restored stock.`, 'warning');
    }
  });

  document.getElementById('clear-daily-expenses-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: "Clear Today's Expenses?",
      message: 'Downloads a backup first, clears expenses logged today, and syncs cleanly to Firebase.',
      confirmLabel: "Backup & Clear Today's",
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    const todayKey = getTodayDateKey();
    const todayCutoff = getPeriodCutoff('today');
    const kept = {};
    Object.entries(state.expenses || {}).forEach(([id, ex]) => {
      if (ex && ex.date !== todayKey && safeNum(ex.timestamp, 0) < todayCutoff) kept[id] = ex;
    });
    state.expenses = kept;
    syncSet('expenses', kept);
    recordAudit('EXPENSE_DELETED', 'EXPENSE', "Cleared today's shop expenses after backup");
    renderExpensesSection();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast("Today's expenses cleared.", 'warning');
  });

  // Daily Shop Expenses
  document.getElementById('expense-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const category = document.getElementById('exp-cat')?.value || 'Chemicals & Consumables';
    const amount = safeNum(document.getElementById('exp-amt')?.value, 0);
    const date = document.getElementById('exp-date')?.value || getTodayDateKey();
    const note = (document.getElementById('exp-note')?.value || '').trim();
    if (amount <= 0) {
      showToast('Enter a valid expense amount greater than ₹0.', 'warning');
      return;
    }
    const ts = Date.parse(`${date}T12:00:00`) || Date.now();
    const res = syncPushWithId('expenses', {
      category,
      amount,
      date,
      note,
      timestamp: ts
    });
    state.expenses[res.id] = res.payload;
    recordAudit('EXPENSE_LOGGED', 'EXPENSE', `${category}: ${formatINR(amount)} (${note || date})`);
    if (document.getElementById('exp-amt')) document.getElementById('exp-amt').value = '';
    if (document.getElementById('exp-note')) document.getElementById('exp-note').value = '';
    renderExpensesSection();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast(`Expense logged: ${formatINR(amount)}`, 'success');
  });

  document.getElementById('expenses-list')?.addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-del-expense]');
    if (!delBtn) return;
    const id = delBtn.dataset.delExpense;
    const exp = state.expenses[id];
    if (!exp) return;
    const ok = await openConfirmModal({
      title: 'Delete Expense Entry?',
      message: `Remove ${exp.category} (${formatINR(exp.amount)})? Enter Admin PIN to confirm.`,
      confirmLabel: 'Delete Expense',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    delete state.expenses[id];
    syncRemove(`expenses/${id}`);
    recordAudit('EXPENSE_DELETED', 'EXPENSE', `Deleted ${exp.category} (${formatINR(exp.amount)})`);
    renderExpensesSection();
    if (state.activeTab === 'analytics') renderAnalytics();
    showToast('Expense removed.', 'warning');
  });

  // Settings Form
  document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPin = document.getElementById('set-new-pin')?.value.trim() || '';
    const googleReviewUrl = sanitizeUrl(
      document.getElementById('set-google-url')?.value.trim() || SHOP_INFO.googleReviewUrl,
      SHOP_INFO.googleReviewUrl
    );
    const patch = {
      shopName: document.getElementById('set-shop-name')?.value.trim() || SHOP_INFO.name,
      proprietor: document.getElementById('set-proprietor')?.value.trim() || SHOP_INFO.proprietor,
      phone: document.getElementById('set-phone')?.value.trim() || SHOP_INFO.phone,
      upiId: document.getElementById('set-upi')?.value.trim() || SHOP_INFO.upiId,
      gstin: (document.getElementById('set-gstin')?.value.trim() || '').toUpperCase(),
      googleReviewUrl,
      defaultBayCapacity: Math.max(1, safeNum(document.getElementById('set-bay-cap')?.value, 2)),
      autoLockMinutes: Math.max(1, safeNum(document.getElementById('set-autolock')?.value, 15))
    };
    if (newPin.length > 0) {
      if (!/^\d{4,12}$/.test(newPin)) {
        showToast('New Admin PIN must be 4 to 12 numeric digits.', 'error');
        return;
      }
      const verified = await openConfirmModal({
        title: 'Authorize Admin PIN Change',
        message: 'Enter your CURRENT Admin PIN to authorize setting the new security PIN.',
        confirmLabel: 'Verify & Update PIN',
        destructive: true,
        requirePin: true,
        verifyPinFn: verifyAdminPin
      });
      if (!verified) {
        showToast('PIN change cancelled.', 'info');
        return;
      }
      patch.adminPinHash = await sha256Hex(newPin);
      recordAudit('PIN_CHANGED', 'SECURITY', 'Admin PIN updated (verified with current PIN)');
    }
    state.settings = { ...state.settings, ...patch };
    state.siteMedia.googleReviewUrl = googleReviewUrl;
    syncUpdate('settings', patch);
    syncUpdate('siteMedia', { googleReviewUrl });
    if (document.getElementById('set-new-pin')) document.getElementById('set-new-pin').value = '';
    resetInactivityTimer();
    showToast('Shop settings saved and synced.', 'success');
  });

  // Firebase Cloud Sync Test, Optional Auth Form & 1-Tap Anonymous Auth
  document.getElementById('fb-test-sync-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('fb-test-sync-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Testing Cloud Sync...';
    }
    try {
      const res = await testFirebaseWrite();
      if (res?.ok) {
        showToast('Cloud Sync Working! Firebase writes allowed without Sign-In.', 'success');
      } else {
        showToast(`Cloud Sync Blocked: ${res?.error || 'Check Firebase RTDB Rules'}`, 'error');
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '✓ Test Cloud Sync (No Sign-In)';
      }
    }
  });

  document.getElementById('fb-auth-anon-btn')?.addEventListener('click', async () => {
    const anonBtn = document.getElementById('fb-auth-anon-btn');
    if (anonBtn) {
      anonBtn.disabled = true;
      anonBtn.textContent = 'Connecting...';
    }
    try {
      await authSignInAnonymous();
      recordAudit('AUTH_SIGNIN', 'SECURITY', 'Firebase Cloud Anonymous Auth connected');
      showToast('Connected to Firebase Cloud Sync!', 'success');
    } catch (err) {
      showToast(`Enable "Anonymous" in Firebase Console -> Authentication -> Sign-in method first (${err?.code || 'auth error'})`, 'error');
    } finally {
      if (anonBtn) {
        anonBtn.disabled = false;
        anonBtn.textContent = '⚡ 1-Tap Quick Connect (No Email/Password Needed)';
      }
    }
  });

  document.getElementById('fb-auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('fb-auth-email')?.value.trim() || '';
    const password = document.getElementById('fb-auth-password')?.value || '';
    if (!email || !password) {
      showToast('Enter both Firebase admin email and password.', 'warning');
      return;
    }
    const btn = document.getElementById('fb-auth-signin-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Signing In...';
    }
    try {
      const user = await authSignIn(email, password);
      recordAudit('AUTH_SIGNIN', 'SECURITY', `Firebase Cloud Auth signed in (${user?.email || email})`);
      if (document.getElementById('fb-auth-password')) document.getElementById('fb-auth-password').value = '';
      showToast(`Signed in to Firebase Cloud as ${user?.email || email}`, 'success');
    } catch (err) {
      showToast(formatFirebaseAuthError(err), 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Sign In';
      }
    }
  });

  document.getElementById('fb-auth-signup-btn')?.addEventListener('click', async () => {
    const email = document.getElementById('fb-auth-email')?.value.trim() || '';
    const password = document.getElementById('fb-auth-password')?.value || '';
    if (!email || !password) {
      showToast('Enter email and a 6+ character password to create an account.', 'warning');
      return;
    }
    if (password.length < 6) {
      showToast('Firebase requires a password of at least 6 characters (shop PIN 8319 is too short).', 'warning');
      return;
    }
    const btn = document.getElementById('fb-auth-signup-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Creating...';
    }
    try {
      const user = await authCreateAccount(email, password);
      recordAudit('AUTH_SIGNIN', 'SECURITY', `Firebase Cloud Auth account created (${user?.email || email})`);
      if (document.getElementById('fb-auth-password')) document.getElementById('fb-auth-password').value = '';
      showToast(`Created & signed in as ${user?.email || email}`, 'success');
    } catch (err) {
      showToast(formatFirebaseAuthError(err), 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Create Account';
      }
    }
  });

  document.getElementById('copy-testing-rules-btn')?.addEventListener('click', async () => {
    const rulesText = '{\n  "rules": {\n    ".read": true,\n    ".write": true\n  }\n}';
    try {
      await navigator.clipboard.writeText(rulesText);
      showToast('Testing Rules JSON copied! Paste it into Firebase Console -> Realtime Database -> Rules -> Publish.', 'success');
    } catch {
      showToast('Copy the JSON block below and paste into Firebase Console -> Realtime Database -> Rules.', 'info');
    }
  });

  document.getElementById('fb-auth-signout-btn')?.addEventListener('click', async () => {
    await authSignOut();
    showToast('Signed out of Firebase Cloud session.', 'info');
  });

  document.getElementById('factory-reset-shop-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Start Clean From Scratch?',
      message:
        'Automatically downloads an Excel + JSON backup, then clears ALL bookings, active wash jobs, spare orders, bills, expenses, stock logs, and audit history so Pushpa Car Gallery starts fresh. Catalog prices, spare parts, offers, and shop settings stay safe. Enter Admin PIN to confirm.',
      confirmLabel: 'Backup & Start Clean',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    const nodesToReset = ['washJobs', 'bookings', 'orders', 'bills', 'stockLogs', 'expenses', 'slotLocks', 'auditLogs'];
    state.washJobs = {};
    state.bookings = {};
    state.orders = {};
    state.bills = {};
    state.stockLogs = {};
    state.expenses = {};
    state.slotLocks = {};
    state.auditLogs = {};
    safeStorage.remove('pcg_audit_log_v1');
    safeStorage.remove('pcg_rtdb_queue_v1');
    nodesToReset.forEach((n) => syncSet(n, {}));
    renderAll();
    showToast('Backup saved & shop reset to a clean slate!', 'success');
  });

  bindJsonImportModalEvents();
}

// ---------------- SUBSCRIPTIONS ----------------
let lastWriteBlockToastAt = 0;

function initSubscriptions() {
  subscribeWriteBlocked(({ isPermission }) => {
    const now = Date.now();
    if (now - lastWriteBlockToastAt < 6000) return;
    lastWriteBlockToastAt = now;
    showToast(
      isPermission
        ? 'Firebase Rules blocked cloud save — go to Shop Settings to Sign In or paste Testing Rules JSON.'
        : 'Cloud sync error — check connection or Shop Settings.',
      'warning'
    );
  });

  subscribeConnectionStatus(({ online, syncing, backend, firebaseBlocked, cloudWriteVerified, authEmail, authUid, pendingWrites }) => {
    const authBadge = document.getElementById('fb-auth-status-badge');
    const signOutBtn = document.getElementById('fb-auth-signout-btn');
    if (authBadge) {
      if (authEmail) {
        authBadge.textContent = `Signed In: ${authEmail}`;
        authBadge.className = 'px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold';
        signOutBtn?.classList.remove('hidden');
      } else if (authUid) {
        authBadge.textContent = 'Cloud Connected (Anonymous Auth)';
        authBadge.className = 'px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold';
        signOutBtn?.classList.remove('hidden');
      } else if (firebaseBlocked) {
        authBadge.textContent = 'Cloud Blocked by Rules — Paste Testing Rules JSON or Sign In';
        authBadge.className = 'px-3 py-1 rounded-full bg-red-100 text-red-800 text-xs font-bold';
        signOutBtn?.classList.add('hidden');
      } else if (cloudWriteVerified) {
        authBadge.textContent = 'Cloud Connected (Open Testing Rules — Sign-In Disabled)';
        authBadge.className = 'px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-bold';
        signOutBtn?.classList.add('hidden');
      } else {
        authBadge.textContent = 'Testing Mode (PIN Session Active — Sign-In Optional)';
        authBadge.className = 'px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-bold';
        signOutBtn?.classList.add('hidden');
      }
    }

    const pill = document.getElementById('sync-status-pill');
    if (!pill) return;
    pill.innerHTML = '';
    const dot = document.createElement('span');
    const txt = document.createElement('span');
    if (syncing) {
      dot.className = 'w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse';
      txt.textContent = `Syncing (${pendingWrites})...`;
      pill.className = 'inline-flex items-center gap-1.5 text-[11px] mt-0.5 text-amber-300';
    } else if (firebaseBlocked && !backend) {
      dot.className = 'w-1.5 h-1.5 rounded-full bg-amber-400';
      txt.textContent = 'Local Mode (Settings -> Cloud)';
      pill.className = 'inline-flex items-center gap-1.5 text-[11px] mt-0.5 text-amber-300';
    } else if (backend) {
      dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400';
      txt.textContent = firebaseBlocked ? 'Online (Local Server)' : 'Online (Server + Cloud)';
      pill.className = 'inline-flex items-center gap-1.5 text-[11px] mt-0.5 text-emerald-300';
    } else if (online) {
      dot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400';
      txt.textContent = pendingWrites > 0 ? `Syncing (${pendingWrites})` : 'Online (Cloud Synced)';
      pill.className = 'inline-flex items-center gap-1.5 text-[11px] mt-0.5 text-emerald-300';
    } else {
      dot.className = 'w-1.5 h-1.5 rounded-full bg-red-400';
      txt.textContent = `Offline (${pendingWrites} queued)`;
      pill.className = 'inline-flex items-center gap-1.5 text-[11px] mt-0.5 text-red-300';
    }
    pill.appendChild(dot);
    pill.appendChild(txt);
  });

  subscribeNode(
    'services',
    (data) => {
      state.services = data && Object.keys(data).length ? data : { ...DEFAULT_SERVICES };
      renderPosCatalog();
      renderCatalogTables();
    },
    DEFAULT_SERVICES
  );

  subscribeNode(
    'inventory',
    (data) => {
      state.inventory = data && Object.keys(data).length ? data : { ...DEFAULT_INVENTORY };
      renderPosCatalog();
      renderCatalogTables();
      renderStockSection();
    },
    DEFAULT_INVENTORY
  );

  subscribeNode(
    'offers',
    (data) => {
      state.offers = data && Object.keys(data).length ? data : {};
      renderOffersManager();
      renderPosCatalog();
      renderCatalogTables();
    },
    {}
  );

  subscribeNode(
    'washJobs',
    (data) => {
      state.washJobs = data && Object.keys(data).length ? data : {};
      renderWashJobs();
      if (state.activeTab === 'analytics') renderAnalytics();
    },
    {}
  );

  subscribeNode('suppliers', (data) => {
    state.suppliers = data && Object.keys(data).length ? data : { ...DEFAULT_SUPPLIERS };
    renderStockSection();
  });

  subscribeNode(
    'siteMedia',
    (data) => {
      state.siteMedia = data && Object.keys(data).length ? { ...DEFAULT_SITE_MEDIA, ...data } : { ...DEFAULT_SITE_MEDIA };
      renderSiteMediaEditor();
      renderSettingsForm();
    },
    DEFAULT_SITE_MEDIA
  );

  subscribeNode(
    'reviews',
    (data) => {
      state.reviews = data && Object.keys(data).length ? data : { ...DEFAULT_REVIEWS };
      renderAdminReviews();
    },
    DEFAULT_REVIEWS
  );

  subscribeNode('auditLogs', (data) => {
    state.auditLogs = data || {};
    if (state.activeTab === 'audit') renderAuditInspector();
  });

  subscribeNode('bookings', (data) => {
    const next = data || {};
    if (state.initialDataLoaded && state.unlocked) {
      const hasNew = Object.keys(next).some((id) => !state.knownBookingIds.has(id));
      if (hasNew) {
        playNotificationChime();
        showToast('New bay booking received!', 'info');
      }
    }
    Object.keys(next).forEach((id) => state.knownBookingIds.add(id));
    state.bookings = next;
    renderBookingsAndOrders();
  });

  subscribeNode('orders', (data) => {
    const next = data || {};
    if (state.initialDataLoaded && state.unlocked) {
      const hasNew = Object.keys(next).some((id) => !state.knownOrderIds.has(id));
      if (hasNew) {
        playNotificationChime();
        showToast('New spare parts order received!', 'info');
      }
    }
    Object.keys(next).forEach((id) => state.knownOrderIds.add(id));
    state.orders = next;
    renderBookingsAndOrders();
  });

  subscribeNode('slotLocks', (data) => {
    state.slotLocks = data || {};
    renderBookingsAndOrders();
  });

  subscribeNode('bills', (data) => {
    state.bills = data || {};
    renderBillsHistory();
    if (state.activeTab === 'analytics') renderAnalytics();
  });

  subscribeNode('expenses', (data) => {
    state.expenses = data || {};
    renderExpensesSection();
    if (state.activeTab === 'analytics') renderAnalytics();
  });

  subscribeNode('stockLogs', (data) => {
    state.stockLogs = data || {};
    renderStockSection();
  });

  subscribeNode('settings', (data) => {
    if (data && Object.keys(data).length) {
      state.settings = { ...state.settings, ...data };
      renderSettingsForm();
    }
    state.initialDataLoaded = true;
  });
}

function boot() {
  startClock();
  initPinGate();
  switchTab('pos');
  bindEvents();
  initSubscriptions();
  renderAll();
  window.setInterval(refreshAdminWashJobTimers, 1000);
}

boot();
