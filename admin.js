// Pushpa Car Gallery - Owner Executive ERP, Zero-Scroll POS, Stock Engine & Analytics
import {
  subscribeNode,
  subscribeConnectionStatus,
  syncSet,
  syncUpdate,
  syncPushWithId,
  syncRemove,
  flushOfflineQueue
} from './firebase-config.js';
import {
  DEFAULT_SERVICES,
  DEFAULT_INVENTORY,
  DEFAULT_SUPPLIERS,
  buildSeedPayload
} from './seed-data.js';
import {
  SHOP_INFO,
  PART_CATEGORIES,
  TIME_SLOTS,
  WASH_STAGES,
  esc,
  sanitizeUrl,
  safeStorage,
  safeNum,
  safeDiv,
  formatINR,
  formatINRDecimal,
  buildWhatsAppUrl,
  buildUpiUri,
  renderQrCode,
  sha256Hex,
  getTodayDateKey,
  formatDateTime,
  generateCode,
  logAuditEvent,
  playNotificationChime,
  showToast,
  openConfirmModal,
  downloadTextFile
} from './utils.js';

const state = {
  unlocked: false,
  failedAttempts: 0,
  lockoutUntil: 0,
  lockoutTimer: null,
  inactivityTimer: null,
  activeTab: 'pos',
  services: {},
  inventory: {},
  bookings: {},
  slotLocks: {},
  orders: {},
  bills: {},
  stockLogs: {},
  suppliers: {},
  settings: {
    shopName: SHOP_INFO.name,
    proprietor: SHOP_INFO.proprietor,
    address: SHOP_INFO.address,
    phone: SHOP_INFO.phone,
    upiId: SHOP_INFO.upiId,
    gstin: SHOP_INFO.defaultGstin,
    defaultBayCapacity: SHOP_INFO.defaultBayCapacity,
    autoLockMinutes: 15,
    adminPinHash: ''
  },
  // POS state
  posSearch: '',
  posFilter: 'all',
  posVehicle: 'SUV',
  posCart: [],
  posDiscountMode: 'rs', // 'rs' | 'pct'
  posPaymentMode: 'Cash', // 'Cash' | 'UPI' | 'Split'
  posPrintFormat: '80mm', // '55mm' | '80mm' | 'a4' | 'warranty'
  lastBill: null,
  // Analytics & Logs state
  anaPeriod: '30d',
  logTypeFilter: 'ALL',
  logSearch: '',
  billsSearch: '',
  lockDate: getTodayDateKey(),
  charts: { rev: null, pay: null, top: null },
  knownBookingIds: new Set(),
  knownOrderIds: new Set(),
  initialDataLoaded: false
};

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

function lockWorkspace(reason = 'Workspace locked.') {
  state.unlocked = false;
  if (state.inactivityTimer) window.clearTimeout(state.inactivityTimer);
  document.getElementById('pin-gate-overlay')?.classList.remove('hidden');
  const inp = document.getElementById('pin-gate-input');
  if (inp) {
    inp.value = '';
    inp.focus();
  }
  logAuditEvent('ADMIN_LOCK', reason);
  renderAuditTrail();
}

function unlockWorkspace() {
  state.unlocked = true;
  state.failedAttempts = 0;
  document.getElementById('pin-gate-overlay')?.classList.add('hidden');
  document.getElementById('pin-gate-error')?.classList.add('hidden');
  resetInactivityTimer();
  logAuditEvent('ADMIN_UNLOCK', 'Executive workspace unlocked');
  renderAll();
}

function initPinGate() {
  const form = document.getElementById('pin-gate-form');
  const input = document.getElementById('pin-gate-input');
  const errEl = document.getElementById('pin-gate-error');
  const btn = document.getElementById('pin-gate-submit');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const now = Date.now();
    if (now < state.lockoutUntil) {
      const secs = Math.ceil((state.lockoutUntil - now) / 1000);
      if (errEl) {
        errEl.textContent = `Too many failed attempts. Locked for ${secs}s.`;
        errEl.classList.remove('hidden');
      }
      return;
    }

    const ok = await verifyAdminPin(input?.value || '');
    if (ok) {
      unlockWorkspace();
      return;
    }

    state.failedAttempts += 1;
    logAuditEvent('PIN_FAILED', `Attempt ${state.failedAttempts} of 5`);
    if (state.failedAttempts >= 5) {
      state.lockoutUntil = Date.now() + 30000;
      state.failedAttempts = 0;
      logAuditEvent('PIN_LOCKOUT', '30-second brute-force lockout triggered');
      if (btn) btn.disabled = true;
      if (state.lockoutTimer) window.clearInterval(state.lockoutTimer);
      state.lockoutTimer = window.setInterval(() => {
        const left = Math.ceil((state.lockoutUntil - Date.now()) / 1000);
        if (left <= 0) {
          window.clearInterval(state.lockoutTimer);
          if (btn) btn.disabled = false;
          if (errEl) errEl.classList.add('hidden');
        } else if (errEl) {
          errEl.textContent = `Locked for ${left}s after 5 incorrect PIN attempts.`;
          errEl.classList.remove('hidden');
        }
      }, 500);
    } else if (errEl) {
      errEl.textContent = `Incorrect PIN (${state.failedAttempts}/5 attempts used).`;
      errEl.classList.remove('hidden');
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

// ---------------- TAB NAVIGATION & LIVE CLOCK ----------------
function switchTab(tabName) {
  state.activeTab = tabName;
  document.querySelectorAll('.admin-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.className = active
      ? 'admin-tab px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap bg-[#1C1611] text-[#FAF8F4]'
      : 'admin-tab px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap text-[#655B51] hover:bg-[#F1ECE2]';
  });
  document.querySelectorAll('.admin-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `tab-${tabName}`);
  });
  if (tabName === 'analytics') renderAnalytics();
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

function renderPosCatalog() {
  document.querySelectorAll('.pos-filter-tab').forEach((btn) => {
    const active = btn.dataset.posFilter === state.posFilter;
    btn.className = active
      ? 'pos-filter-tab px-3 py-1 rounded-lg text-xs font-semibold bg-[#1C1611] text-white'
      : 'pos-filter-tab px-3 py-1 rounded-lg text-xs font-semibold text-[#655B51]';
  });

  document.querySelectorAll('.pos-veh-tab').forEach((btn) => {
    const active = btn.dataset.posVeh === state.posVehicle;
    btn.className = active
      ? 'pos-veh-tab px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#C99A3B] text-[#1C1611]'
      : 'pos-veh-tab px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#655B51]';
  });

  const grid = document.getElementById('pos-catalog-grid');
  if (!grid) return;

  const q = state.posSearch.trim().toLowerCase();
  const entries = [];

  if (state.posFilter === 'all' || state.posFilter === 'service') {
    Object.values(state.services || {}).forEach((srv) => {
      if (!srv || srv.active === false) return;
      if (q && !`${srv.name} ${srv.category}`.toLowerCase().includes(q)) return;
      entries.push({
        kind: 'service',
        id: srv.id,
        name: srv.name,
        sub: `${srv.category} | ${state.posVehicle}`,
        price: getServicePrice(srv, state.posVehicle),
        cost: Math.round(getServicePrice(srv, state.posVehicle) * 0.25),
        stock: null
      });
    });
  }

  if (state.posFilter === 'all' || state.posFilter === 'part') {
    Object.values(state.inventory || {}).forEach((item) => {
      if (!item || item.active === false) return;
      if (q && !`${item.name} ${item.sku} ${item.category}`.toLowerCase().includes(q)) return;
      entries.push({
        kind: 'part',
        id: item.id,
        name: item.name,
        sub: `${item.sku} | ${item.category}`,
        price: safeNum(item.sellingPrice, 0),
        cost: safeNum(item.costingPrice, 0),
        stock: Math.max(0, safeNum(item.stockQty, 0))
      });
    });
  }

  if (entries.length === 0) {
    grid.innerHTML =
      '<div class="col-span-full p-6 text-center text-xs text-[#655B51]">No services or spare parts matched. Seed default catalog in Catalog tab if empty.</div>';
    return;
  }

  grid.innerHTML = entries
    .map((e) => {
      const out = e.kind === 'part' && e.stock <= 0;
      return `
        <button type="button" ${out ? 'disabled' : ''} data-pos-add="${esc(e.kind)}:${esc(e.id)}" class="p-3 rounded-xl border text-left transition-all flex flex-col justify-between ${
          out
            ? 'bg-neutral-100 border-[#1C1611]/10 opacity-50 cursor-not-allowed'
            : 'bg-white border-[#1C1611]/12 hover:border-[#C99A3B] hover:shadow-sm'
        }">
          <div>
            <div class="flex items-center justify-between gap-2">
              <span class="text-[10px] font-bold uppercase tracking-wider ${e.kind === 'service' ? 'text-[#9A7222]' : 'text-[#0F7648]'}">${esc(e.kind === 'service' ? 'Service' : 'Spare Part')}</span>
              ${
                e.stock !== null
                  ? `<span class="text-[10px] font-semibold tabular-nums ${e.stock <= 3 ? 'text-[#B42318]' : 'text-[#655B51]'}">Stock: ${e.stock}</span>`
                  : ''
              }
            </div>
            <p class="mt-1 text-xs font-bold text-[#1C1611] line-clamp-2">${esc(e.name)}</p>
            <p class="mt-0.5 text-[10px] text-[#655B51] truncate">${esc(e.sub)}</p>
          </div>
          <p class="mt-2 font-display text-xl font-bold text-[#1C1611] tabular-nums">${esc(formatINR(e.price))}</p>
        </button>
      `;
    })
    .join('');
}

function computePosTotals() {
  const subtotal = state.posCart.reduce((sum, line) => sum + safeNum(line.unitPrice, 0) * safeNum(line.qty, 1), 0);
  const rawDisc = Math.max(0, safeNum(document.getElementById('pos-discount-val')?.value, 0));
  const discount = state.posDiscountMode === 'pct' ? Math.min(subtotal, (subtotal * Math.min(100, rawDisc)) / 100) : Math.min(subtotal, rawDisc);
  const taxable = Math.max(0, subtotal - discount);
  const gstEnabled = Boolean(document.getElementById('pos-gst-toggle')?.checked);
  const gstAmount = gstEnabled ? Math.round(taxable * 0.18 * 100) / 100 : 0;
  const grandTotal = Math.round(taxable + gstAmount);
  const totalCost = state.posCart.reduce((sum, line) => sum + safeNum(line.unitCost, 0) * safeNum(line.qty, 1), 0);
  const profit = Math.round(taxable - totalCost);
  const cashGiven = Math.max(0, safeNum(document.getElementById('pos-cash-given')?.value, 0));
  const changeReturned = state.posPaymentMode === 'Cash' && cashGiven > grandTotal ? cashGiven - grandTotal : 0;

  return { subtotal, discount, gstEnabled, gstAmount, grandTotal, profit, cashGiven, changeReturned };
}

function renderPosCart() {
  const list = document.getElementById('pos-cart-list');
  if (list) {
    if (state.posCart.length === 0) {
      list.innerHTML =
        '<div class="h-full flex items-center justify-center text-xs text-[#655B51] text-center p-6">Tap any service or spare part on the left to build a bill.</div>';
    } else {
      list.innerHTML = state.posCart
        .map((line, idx) => {
          const lineTotal = safeNum(line.unitPrice, 0) * safeNum(line.qty, 1);
          return `
            <div class="p-2.5 rounded-xl bg-white border border-[#1C1611]/12 flex items-center justify-between gap-2 text-xs">
              <div class="min-w-0 flex-1">
                <p class="font-bold text-[#1C1611] truncate">${esc(line.name)}</p>
                <p class="text-[11px] text-[#655B51] tabular-nums">${esc(formatINR(line.unitPrice))} each</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" data-cart-op="dec" data-idx="${idx}" class="w-6 h-6 rounded bg-[#F1ECE2] font-bold">-</button>
                <span class="w-5 text-center font-bold tabular-nums">${esc(line.qty)}</span>
                <button type="button" data-cart-op="inc" data-idx="${idx}" class="w-6 h-6 rounded bg-[#F1ECE2] font-bold">+</button>
              </div>
              <span class="w-16 text-right font-bold tabular-nums">${esc(formatINR(lineTotal))}</span>
              <button type="button" data-cart-op="del" data-idx="${idx}" class="text-[#B42318] font-bold px-1" aria-label="Remove line">x</button>
            </div>
          `;
        })
        .join('');
    }
  }

  const totals = computePosTotals();
  const totalEl = document.getElementById('pos-grand-total');
  const changeEl = document.getElementById('pos-change-return');
  if (totalEl) totalEl.textContent = formatINR(totals.grandTotal);
  if (changeEl) changeEl.textContent = formatINR(totals.changeReturned);

  document.querySelectorAll('.pos-pay-btn').forEach((btn) => {
    const active = btn.dataset.pay === state.posPaymentMode;
    btn.className = active
      ? 'pos-pay-btn py-1.5 rounded-xl border text-xs font-bold bg-[#1C1611] text-[#FAF8F4] border-[#1C1611]'
      : 'pos-pay-btn py-1.5 rounded-xl border text-xs font-semibold bg-white text-[#1C1611] border-[#1C1611]/15';
  });

  document.querySelectorAll('.pos-fmt-btn').forEach((btn) => {
    const active = btn.dataset.fmt === state.posPrintFormat;
    btn.className = active
      ? 'pos-fmt-btn px-2 py-1 rounded-md font-bold bg-[#1C1611] text-white'
      : 'pos-fmt-btn px-2 py-1 rounded-md font-semibold text-[#655B51]';
  });

  const cashRow = document.getElementById('pos-cash-row');
  const upiPrev = document.getElementById('pos-upi-preview');
  const upiQr = document.getElementById('pos-upi-qr-box');
  const upiVpa = document.getElementById('pos-upi-vpa-label');
  const upiAmt = document.getElementById('pos-upi-amt-label');

  if (cashRow) cashRow.classList.toggle('hidden', state.posPaymentMode === 'UPI');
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
  const showGstin = Boolean(bill.gstEnabled && state.settings.gstin);

  if (format === 'warranty') {
    const hasCoating = (bill.items || []).some((i) => /ceramic|ppf|graphene|teflon/i.test(i.name));
    return `
      <div class="print-sheet-warranty bg-white">
        <div class="flex items-center justify-between border-b-2 border-[#9A7222] pb-4">
          <div class="flex items-center gap-3">
            <img src="pushpacarlogo.jpg" alt="Logo" class="w-16 h-16 rounded-xl object-cover" />
            <div>
              <h1 style="font-family:var(--font-crest); font-size:22px; font-weight:700; margin:0;">${esc(shopName)}</h1>
              <p style="font-size:11px; color:#555; margin:2px 0 0;">Official Coating &amp; Protection Warranty Certificate</p>
            </div>
          </div>
          <div style="text-align:right; font-size:11px;">
            <p><strong>Cert Ref:</strong> ${esc(bill.billNo)}</p>
            <p><strong>Issued:</strong> ${esc(formatDateTime(bill.timestamp))}</p>
          </div>
        </div>
        <div style="margin:20px 0; padding:14px; background:#FAF8F4; border:1px solid #C99A3B;">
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
            <img src="pushpacarlogo.jpg" alt="Logo" class="w-14 h-14 rounded-lg object-cover" />
            <div>
              <h1 style="font-size:20px; font-weight:700; margin:0;">${esc(shopName)}</h1>
              <p style="font-size:11px; color:#444;">${esc(shopAddr)}</p>
              <p style="font-size:11px; color:#444;">Phone: ${esc(shopPhone)} | UPI: ${esc(vpa)}</p>
              ${showGstin ? `<p style="font-size:11px; font-weight:700;">GSTIN: ${esc(state.settings.gstin)}</p>` : ''}
            </div>
          </div>
          <div style="text-align:right; font-size:12px;">
            <p style="font-size:15px; font-weight:700;">${bill.gstEnabled ? 'TAX INVOICE' : 'LUXURY SERVICE INVOICE'}</p>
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
                  <td style="padding:6px 4px; text-align:right;">${esc(formatINR(it.unitPrice * it.qty))}</td>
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
              <p style="margin-top:6px; color:#555;">${esc(SHOP_INFO.devCreditText)}</p>
            </div>
          </div>
          <div style="width:240px; font-size:12px;">
            <div style="display:flex; justify-content:space-between;"><span>Subtotal</span><span>${esc(formatINR(bill.subtotal))}</span></div>
            ${bill.discount > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Discount</span><span>-${esc(formatINR(bill.discount))}</span></div>` : ''}
            ${bill.gstEnabled ? `<div style="display:flex; justify-content:space-between;"><span>GST (18%)</span><span>${esc(formatINRDecimal(bill.gstAmount))}</span></div>` : ''}
            <div style="display:flex; justify-content:space-between; font-size:16px; font-weight:700; border-top:1.5px solid #111; margin-top:6px; padding-top:6px;">
              <span>Grand Total</span><span>${esc(formatINR(bill.grandTotal))}</span>
            </div>
            <p style="margin-top:4px; font-size:11px; color:#444;">Paid via: ${esc(bill.paymentMode)}</p>
          </div>
        </div>
      </div>
    `;
  }

  const sheetCls = format === '55mm' ? 'print-sheet-55mm' : 'print-sheet-80mm';
  return `
    <div class="${sheetCls} bg-white p-3 border border-black/15">
      <div style="text-align:center;">
        <img src="pushpacarlogo.jpg" alt="Logo" style="width:44px; height:44px; margin:0 auto 4px; border-radius:6px; object-fit:cover;" />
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
              <td style="padding:2px 0;">${esc(it.name)} x${esc(it.qty)}</td>
              <td style="text-align:right; padding:2px 0;">${esc(formatINR(it.unitPrice * it.qty))}</td>
            </tr>`
          )
          .join('')}
      </table>
      <div style="border-top:1px dashed #000; margin-top:6px; padding-top:4px;">
        <div style="display:flex; justify-content:space-between;"><span>Subtotal</span><span>${esc(formatINR(bill.subtotal))}</span></div>
        ${bill.discount > 0 ? `<div style="display:flex; justify-content:space-between;"><span>Discount</span><span>-${esc(formatINR(bill.discount))}</span></div>` : ''}
        ${bill.gstEnabled ? `<div style="display:flex; justify-content:space-between;"><span>GST 18%</span><span>${esc(formatINRDecimal(bill.gstAmount))}</span></div>` : ''}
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
      format === '55mm' ? 76 : 96,
      '#000000'
    );
  }
}

/**
 * SYNCHRONOUS CHECKOUT: Never awaits network before window.print().
 * Updates local state, localStorage cache, and print stage synchronously,
 * queues Firebase RTDB sync in background, clears cart immediately.
 */
function finalizePosBill({ printAfterSave = false } = {}) {
  if (state.posCart.length === 0) {
    showToast('Add at least one service or spare part to bill.', 'warning');
    return;
  }

  const totals = computePosTotals();
  const customerName = document.getElementById('pos-cust-name')?.value.trim() || 'Walk-In Guest';
  const phone = document.getElementById('pos-cust-phone')?.value.trim() || '';
  const vehicleNumber = (document.getElementById('pos-cust-reg')?.value.trim() || '').toUpperCase();
  const billNo = generateCode('INV');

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
    grandTotal: totals.grandTotal,
    paymentMode: state.posPaymentMode,
    cashGiven: totals.cashGiven,
    changeReturned: totals.changeReturned,
    profit: totals.profit,
    timestamp: Date.now()
  };

  // 1. Synchronous persistence & Firebase queue
  const { payload } = syncPushWithId('bills', billData);
  state.bills[payload.id] = payload;
  state.lastBill = payload;

  // 2. Auto-deduct spare part stock & record SALE logs synchronously
  itemsSnapshot.forEach((line) => {
    if (line.kind === 'part' && state.inventory[line.id]) {
      const item = state.inventory[line.id];
      const nextQty = Math.max(0, safeNum(item.stockQty, 0) - safeNum(line.qty, 1));
      item.stockQty = nextQty;
      syncUpdate(`inventory/${line.id}`, { stockQty: nextQty });

      const logRes = syncPushWithId('stockLogs', {
        itemId: line.id,
        itemName: item.name,
        type: 'SALE',
        qtyDelta: -safeNum(line.qty, 1),
        unitCost: safeNum(item.costingPrice, 0),
        supplier: '',
        note: `POS Bill ${billNo}`,
        timestamp: Date.now()
      });
      state.stockLogs[logRes.id] = logRes.payload;
    }
  });

  // 3. Clear cart immediately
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
  logAuditEvent('POS_BILL_SAVED', `${billNo} | ${formatINR(payload.grandTotal)} | ${payload.paymentMode}`);

  // 4. Synchronous window.print() inside the exact user click gesture!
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
  const msg = [
    `*Pushpa Car Gallery - Invoice ${bill.billNo}*`,
    `Customer: ${bill.customerName || 'Guest'}${bill.vehicleNumber ? ` | Vehicle: ${bill.vehicleNumber}` : ''}`,
    `Date: ${formatDateTime(bill.timestamp)}`,
    '--------------------------------',
    ...(bill.items || []).map((i) => `${i.name} x${i.qty} = ${formatINR(i.unitPrice * i.qty)}`),
    '--------------------------------',
    bill.discount > 0 ? `Discount: -${formatINR(bill.discount)}` : '',
    bill.gstEnabled ? `GST (18%): ${formatINRDecimal(bill.gstAmount)}` : '',
    `*Grand Total: ${formatINR(bill.grandTotal)}* (${bill.paymentMode})`,
    `Pay via UPI (${vpa}): ${upiLink}`,
    '',
    SHOP_INFO.devCreditText
  ]
    .filter((l) => l !== '')
    .join('\n');

  window.open(buildWhatsAppUrl(bill.phone || state.settings.phone, msg), '_blank', 'noopener');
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
  const partsSold = bills.reduce(
    (s, b) => s + (b.items || []).filter((i) => i.kind === 'part').reduce((q, i) => q + safeNum(i.qty, 1), 0),
    0
  );
  const avgBill = safeDiv(gross, bills.length, 0);
  return { count: bills.length, gross, profit, cash, upi, partsSold, avgBill };
}

function renderAnalytics() {
  document.querySelectorAll('.ana-period-btn').forEach((btn) => {
    const active = btn.dataset.period === state.anaPeriod;
    btn.className = active
      ? 'ana-period-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#1C1611] text-white'
      : 'ana-period-btn px-3 py-1.5 rounded-lg text-xs font-semibold text-[#655B51]';
  });

  const cutoff = getPeriodCutoff(state.anaPeriod);
  const stats = computeRollup(cutoff);
  const bookingsCount = Object.values(state.bookings || {}).filter((b) => b && safeNum(b.createdAt, 0) >= cutoff).length;

  const kpis = [
    { label: 'Total Gross Revenue', value: formatINR(stats.gross), sub: `${stats.count} invoices`, accent: 'text-[#9A7222]' },
    { label: 'Bills Served', value: String(stats.count), sub: `Avg ${formatINR(stats.avgBill)}`, accent: 'text-[#1C1611]' },
    { label: 'Wash Bookings', value: String(bookingsCount), sub: 'Studio bays', accent: 'text-[#9A7222]' },
    { label: 'Parts Sold', value: String(stats.partsSold), sub: 'Units billed', accent: 'text-[#0F7648]' },
    { label: 'Cash vs UPI', value: `${formatINR(stats.cash)}`, sub: `UPI ${formatINR(stats.upi)}`, accent: 'text-[#1C1611]' },
    { label: 'Est. Net Profit', value: formatINR(stats.profit), sub: `${safeDiv(stats.profit * 100, stats.gross, 0).toFixed(1)}% margin`, accent: 'text-[#0F7648]' }
  ];

  const kpiGrid = document.getElementById('ana-kpi-grid');
  if (kpiGrid) {
    kpiGrid.innerHTML = kpis
      .map(
        (k) => `
      <div class="pos-surface rounded-2xl p-4">
        <p class="text-[11px] font-semibold uppercase tracking-wider text-[#655B51]">${esc(k.label)}</p>
        <p class="mt-1.5 font-display text-3xl font-bold tabular-nums ${k.accent}">${esc(k.value)}</p>
        <p class="mt-1 text-xs text-[#655B51] tabular-nums">${esc(k.sub)}</p>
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
      <div class="pos-espresso-surface rounded-2xl p-5">
        <p class="text-xs font-semibold uppercase tracking-wider text-[#C99A3B]">${esc(c.title)}</p>
        <div class="mt-3 flex items-baseline justify-between">
          <span class="font-display text-3xl font-bold text-white tabular-nums">${esc(formatINR(c.data.gross))}</span>
          <span class="text-xs text-emerald-300 font-semibold tabular-nums">Profit ${esc(formatINR(c.data.profit))}</span>
        </div>
        <p class="mt-2 text-xs text-[#FAF8F4]/70 tabular-nums">${c.data.count} Bills | Avg ${esc(formatINR(c.data.avgBill))} | ${c.data.partsSold} Parts</p>
      </div>`
      )
      .join('');
  }

  if (typeof window.Chart !== 'function') return;

  const activeBills = Object.values(state.bills || {}).filter((b) => b && !b.voided && safeNum(b.timestamp, 0) >= cutoff);

  // 1. Daily Revenue vs Net Profit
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
          { label: 'Gross Revenue (₹)', data: dayKeys.length ? dayKeys.map((k) => byDay[k].rev) : [0], backgroundColor: '#1C1611', borderRadius: 6 },
          { label: 'Est. Profit (₹)', data: dayKeys.length ? dayKeys.map((k) => byDay[k].profit) : [0], backgroundColor: '#C99A3B', borderRadius: 6 }
        ]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  // 2. Payment Mode Doughnut
  const payTotals = { Cash: 0, UPI: 0, Split: 0 };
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
        labels: ['Cash', 'UPI', 'Split'],
        datasets: [{ data: [payTotals.Cash, payTotals.UPI, payTotals.Split], backgroundColor: ['#0F7648', '#C99A3B', '#1C1611'] }]
      },
      options: { responsive: true, maintainAspectRatio: false }
    });
  }

  // 3. Top Sellers Horizontal Bar
  const itemSales = {};
  activeBills.forEach((b) => {
    (b.items || []).forEach((it) => {
      itemSales[it.name] = (itemSales[it.name] || 0) + safeNum(it.unitPrice, 0) * safeNum(it.qty, 1);
    });
  });
  const topEntries = Object.entries(itemSales)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  if (state.charts.top) state.charts.top.destroy();
  const ctxTop = document.getElementById('chart-top-sellers');
  if (ctxTop) {
    state.charts.top = new window.Chart(ctxTop, {
      type: 'bar',
      data: {
        labels: topEntries.length ? topEntries.map((e) => e[0]) : ['No Sales Recorded Yet'],
        datasets: [{ label: 'Revenue (₹)', data: topEntries.length ? topEntries.map((e) => e[1]) : [0], backgroundColor: '#0F7648', borderRadius: 6 }]
      },
      options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false }
    });
  }
}

// ---------------- BOOKINGS, SLOT LOCKS & PARTS ORDERS ----------------
function renderBookingsAndOrders() {
  const bookings = Object.values(state.bookings || {}).sort((a, b) => safeNum(b.createdAt, 0) - safeNum(a.createdAt, 0));
  const orders = Object.values(state.orders || {}).sort((a, b) => safeNum(b.createdAt, 0) - safeNum(a.createdAt, 0));

  const pendingBadge = document.getElementById('pending-badge');
  const openCount = bookings.filter((b) => b.status !== 'Ready').length + orders.filter((o) => o.status === 'Pending Confirmation').length;
  if (pendingBadge) pendingBadge.textContent = String(openCount);

  const bList = document.getElementById('admin-bookings-list');
  if (bList) {
    bList.innerHTML = bookings.length
      ? bookings
          .map((b) => {
            const idx = Math.max(0, WASH_STAGES.indexOf(b.status));
            const nextStage = idx < WASH_STAGES.length - 1 ? WASH_STAGES[idx + 1] : null;
            return `
              <div class="pos-surface rounded-2xl p-4 space-y-2.5">
                <div class="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <span class="text-[11px] font-bold text-[#9A7222]">${esc(b.bookingCode)} | ${esc(b.date)} ${esc(b.timeSlot)}</span>
                    <h4 class="font-display text-2xl font-bold text-[#1C1611]">${esc(b.customerName)} (${esc(b.vehicleNumber)})</h4>
                    <p class="text-xs text-[#655B51]">${esc(b.phone)} | ${esc(b.vehicleType)} | ${esc((b.serviceNames || []).join(', '))}</p>
                  </div>
                  <span class="px-3 py-1 rounded-full bg-[#1C1611] text-[#FAF8F4] text-xs font-bold">${esc(b.status)}</span>
                </div>
                <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1C1611]/10">
                  ${
                    nextStage
                      ? `<button type="button" data-bkg-stage="${esc(b.id)}:${esc(nextStage)}" class="px-3 py-1.5 rounded-xl bg-[#0F7648] text-white text-xs font-bold">Advance to ${esc(nextStage)}</button>`
                      : '<span class="text-xs font-semibold text-[#0F7648]">Ready for Pickup</span>'
                  }
                  <button type="button" data-bkg-pos="${esc(b.id)}" class="px-3 py-1.5 rounded-xl bg-[#C99A3B]/25 text-[#1C1611] text-xs font-bold">Convert to POS Bill</button>
                  <a href="${esc(buildWhatsAppUrl(b.phone, `Hello ${b.customerName}, your Pushpa Car Gallery booking ${b.bookingCode} (${b.vehicleNumber}) status is now: ${b.status}.`))}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-xl border border-[#1C1611]/20 text-xs font-semibold">WhatsApp Update</a>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="pos-surface rounded-2xl p-6 text-center text-xs text-[#655B51]">No studio bookings yet.</div>';
  }

  const lockGrid = document.getElementById('admin-slot-locks-grid');
  if (lockGrid) {
    lockGrid.innerHTML = TIME_SLOTS.map((slot) => {
      const blocked = Boolean(state.slotLocks?.[state.lockDate]?.[slot.key]?.blocked);
      return `
        <button type="button" data-toggle-lock="${esc(slot.key)}" class="p-2 rounded-xl border text-xs font-semibold transition-colors ${
          blocked
            ? 'bg-[#B42318] text-white border-[#B42318]'
            : 'bg-white text-[#1C1611] border-[#1C1611]/15 hover:border-[#C99A3B]'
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
          <div class="p-3.5 rounded-xl bg-white border border-[#1C1611]/12 space-y-2 text-xs">
            <div class="flex items-center justify-between">
              <strong class="text-[#9A7222]">${esc(o.orderCode)}</strong>
              <span class="font-bold text-[#0F7648] tabular-nums">${esc(formatINR(o.grandTotal))}</span>
            </div>
            <p class="font-bold text-[#1C1611]">${esc(o.customerName)} (${esc(o.phone)})</p>
            <p class="text-[#655B51]">${esc((o.items || []).map((i) => `${i.name} x${i.qty}`).join(', '))}</p>
            <div class="flex flex-wrap gap-2 pt-1">
              <button type="button" data-order-pos="${esc(o.id)}" class="px-2.5 py-1 rounded-lg bg-[#1C1611] text-white font-semibold">Load into POS</button>
              <button type="button" data-order-done="${esc(o.id)}" class="px-2.5 py-1 rounded-lg bg-[#0F7648] text-white font-semibold">${esc(o.status === 'Completed' ? 'Completed' : 'Mark Completed')}</button>
            </div>
          </div>`
          )
          .join('')
      : '<p class="text-xs text-[#655B51]">No incoming spare parts orders yet.</p>';
  }
}

// ---------------- LIVE CATALOG MANAGER ----------------
function renderCatalogTables() {
  const srvTable = document.getElementById('catalog-services-table');
  if (srvTable) {
    const rows = Object.values(state.services || {});
    srvTable.innerHTML = `
      <table class="w-full text-xs text-left border-collapse">
        <thead>
          <tr class="border-b border-[#1C1611]/15 text-[#655B51]">
            <th class="py-2 pr-3">Service</th>
            <th class="py-2 px-2">Category</th>
            <th class="py-2 px-2">Hatch / Sedan / SUV / Luxury</th>
            <th class="py-2 px-2">Active</th>
            <th class="py-2 pl-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (s) => `
            <tr class="border-b border-[#1C1611]/10">
              <td class="py-2.5 pr-3 font-semibold">${esc(s.name)}</td>
              <td class="py-2.5 px-2">${esc(s.category)}</td>
              <td class="py-2.5 px-2 tabular-nums">${esc(formatINR(s.prices?.Hatchback))} / ${esc(formatINR(s.prices?.Sedan))} / ${esc(formatINR(s.prices?.SUV))} / ${esc(formatINR(s.prices?.Luxury))}</td>
              <td class="py-2.5 px-2">
                <button type="button" data-toggle-srv="${esc(s.id)}" class="px-2 py-0.5 rounded font-semibold ${s.active !== false ? 'bg-emerald-100 text-[#0F7648]' : 'bg-neutral-200 text-[#655B51]'}">${s.active !== false ? 'Live' : 'Hidden'}</button>
              </td>
              <td class="py-2.5 pl-2 text-right space-x-2">
                <button type="button" data-edit-srv="${esc(s.id)}" class="font-semibold text-[#9A7222] hover:underline">Edit</button>
                <button type="button" data-del-srv="${esc(s.id)}" class="font-semibold text-[#B42318] hover:underline">Delete</button>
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
          <tr class="border-b border-[#1C1611]/15 text-[#655B51]">
            <th class="py-2 pr-3">SKU &amp; Part</th>
            <th class="py-2 px-2">Cost (₹)</th>
            <th class="py-2 px-2">Selling (₹)</th>
            <th class="py-2 px-2">MRP (₹)</th>
            <th class="py-2 px-2">Stock</th>
            <th class="py-2 px-2">Active</th>
            <th class="py-2 pl-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (p) => `
            <tr class="border-b border-[#1C1611]/10">
              <td class="py-2.5 pr-3">
                <span class="font-bold block">${esc(p.name)}</span>
                <span class="text-[10px] text-[#655B51]">${esc(p.sku)} | ${esc(p.category)}</span>
              </td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:costingPrice" value="${esc(p.costingPrice)}" class="w-20 px-2 py-1 rounded border border-[#1C1611]/15 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:sellingPrice" value="${esc(p.sellingPrice)}" class="w-20 px-2 py-1 rounded border border-[#1C1611]/15 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:mrp" value="${esc(p.mrp)}" class="w-20 px-2 py-1 rounded border border-[#1C1611]/15 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2"><input type="number" min="0" data-inline-part="${esc(p.id)}:stockQty" value="${esc(p.stockQty)}" class="w-16 px-2 py-1 rounded border border-[#1C1611]/15 bg-white tabular-nums" /></td>
              <td class="py-2.5 px-2">
                <button type="button" data-toggle-part="${esc(p.id)}" class="px-2 py-0.5 rounded font-semibold ${p.active !== false ? 'bg-emerald-100 text-[#0F7648]' : 'bg-neutral-200 text-[#655B51]'}">${p.active !== false ? 'Live' : 'Hidden'}</button>
              </td>
              <td class="py-2.5 pl-2 text-right space-x-2">
                <button type="button" data-edit-part="${esc(p.id)}" class="font-semibold text-[#9A7222] hover:underline">Edit</button>
                <button type="button" data-del-part="${esc(p.id)}" class="font-semibold text-[#B42318] hover:underline">Delete</button>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;
  }
}

// ---------------- STOCK LEDGER & SUPPLIERS ----------------
function renderStockSection() {
  const lowItems = Object.values(state.inventory || {}).filter(
    (p) => p && safeNum(p.stockQty, 0) <= safeNum(p.lowStockThreshold, 3)
  );
  const banner = document.getElementById('low-stock-banner');
  if (banner) {
    if (lowItems.length === 0) {
      banner.classList.add('hidden');
    } else {
      banner.classList.remove('hidden');
      banner.innerHTML = `
        <p class="text-xs font-bold uppercase tracking-wider text-[#B42318]">Low Stock Alerts (${lowItems.length} items)</p>
        <div class="flex flex-wrap gap-2">
          ${lowItems
            .map((item) => {
              const sup = state.suppliers[item.supplierId];
              const waUrl = sup
                ? buildWhatsAppUrl(sup.phone, `Hello ${sup.contact || sup.name}, please send reorder quote for ${item.name} (SKU: ${item.sku}) to Pushpa Car Gallery, Khammam.`)
                : '#';
              return `
                <div class="px-3 py-1.5 rounded-xl bg-white border border-amber-400/50 text-xs flex items-center gap-2">
                  <span><strong>${esc(item.name)}</strong> (${esc(item.stockQty)} left)</span>
                  ${sup ? `<a href="${esc(waUrl)}" target="_blank" rel="noopener" class="text-[#0F7648] font-bold hover:underline">Reorder (${esc(sup.name)})</a>` : ''}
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
      ? 'log-type-btn px-2.5 py-1 rounded font-semibold bg-[#1C1611] text-white'
      : 'log-type-btn px-2.5 py-1 rounded font-semibold text-[#655B51]';
  });

  const ledgerEl = document.getElementById('stock-ledger-list');
  if (ledgerEl) {
    const q = state.logSearch.trim().toLowerCase();
    const logs = Object.values(state.stockLogs || {})
      .filter((l) => {
        if (!l) return false;
        if (state.logTypeFilter !== 'ALL' && l.type !== state.logTypeFilter) return false;
        if (q && !`${l.itemName} ${l.note} ${l.supplier}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0));

    ledgerEl.innerHTML = logs.length
      ? logs
          .map(
            (l) => `
          <div class="p-3 rounded-xl bg-white border border-[#1C1611]/10 flex items-center justify-between gap-3 text-xs">
            <div>
              <span class="font-bold px-2 py-0.5 rounded mr-1.5 ${
                l.type === 'IN' ? 'bg-emerald-100 text-[#0F7648]' : l.type === 'SALE' ? 'bg-amber-100 text-[#9A7222]' : 'bg-red-100 text-[#B42318]'
              }">${esc(l.type)}</span>
              <strong class="text-[#1C1611]">${esc(l.itemName)}</strong>
              <p class="text-[11px] text-[#655B51] mt-0.5">${esc(l.note || l.supplier || '-')} | ${esc(formatDateTime(l.timestamp))}</p>
            </div>
            <span class="font-bold tabular-nums ${l.qtyDelta >= 0 ? 'text-[#0F7648]' : 'text-[#B42318]'}">${l.qtyDelta >= 0 ? '+' : ''}${esc(l.qtyDelta)}</span>
          </div>`
          )
          .join('')
      : '<p class="text-xs text-[#655B51]">No stock movements recorded.</p>';
  }

  const supEl = document.getElementById('suppliers-list');
  if (supEl) {
    const list = Object.values(state.suppliers || {});
    supEl.innerHTML = list.length
      ? list
          .map(
            (s) => `
          <div class="p-3.5 rounded-xl bg-white border border-[#1C1611]/12 text-xs space-y-1">
            <div class="flex items-center justify-between">
              <strong class="text-sm text-[#1C1611]">${esc(s.name)}</strong>
              <span class="text-[#655B51]">${esc(s.city || '')}</span>
            </div>
            <p class="text-[#655B51]">${esc(s.contact || '')} | ${esc(s.phone)}</p>
            <p class="text-[11px] text-[#9A7222]">${esc(s.categories || '')}</p>
            <div class="pt-1 flex gap-2">
              <a href="${esc(buildWhatsAppUrl(s.phone, `Hello ${s.contact || s.name}, Pushpa Car Gallery Khammam would like to place a spare parts stock order.`))}" target="_blank" rel="noopener" class="font-bold text-[#0F7648] hover:underline">WhatsApp Reorder</a>
            </div>
          </div>`
          )
          .join('')
      : '<p class="text-xs text-[#655B51]">No suppliers added yet.</p>';
  }
}

// ---------------- BILL HISTORY & BACKUPS ----------------
function buildCsvBackup() {
  const header = ['Bill No', 'Date', 'Customer', 'Phone', 'Vehicle', 'Payment Mode', 'Subtotal', 'Discount', 'GST', 'Grand Total', 'Est. Profit', 'Status'];
  const rows = Object.values(state.bills || {})
    .sort((a, b) => safeNum(b.timestamp, 0) - safeNum(a.timestamp, 0))
    .map((b) => [
      b.billNo,
      formatDateTime(b.timestamp),
      b.customerName || '',
      b.phone || '',
      b.vehicleNumber || '',
      b.paymentMode || '',
      safeNum(b.subtotal, 0),
      safeNum(b.discount, 0),
      safeNum(b.gstAmount, 0),
      safeNum(b.grandTotal, 0),
      safeNum(b.profit, 0),
      b.voided ? 'VOIDED' : 'ACTIVE'
    ]);
  const escapeCsv = (val) => `"${String(val).replace(/"/g, '""')}"`;
  return [header, ...rows].map((r) => r.map(escapeCsv).join(',')).join('\n');
}

function downloadFullBackups() {
  const stamp = getTodayDateKey();
  downloadTextFile(`pushpa-car-gallery-bills-${stamp}.csv`, buildCsvBackup(), 'text/csv;charset=utf-8');
  downloadTextFile(
    `pushpa-car-gallery-backup-${stamp}.json`,
    JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        services: state.services,
        inventory: state.inventory,
        bookings: state.bookings,
        orders: state.orders,
        bills: state.bills,
        stockLogs: state.stockLogs,
        suppliers: state.suppliers
      },
      null,
      2
    ),
    'application/json'
  );
}

function renderBillsHistory() {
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
    wrap.innerHTML = '<p class="text-xs text-[#655B51] p-4 text-center">No invoices found.</p>';
    return;
  }

  wrap.innerHTML = `
    <table class="w-full text-xs text-left border-collapse">
      <thead>
        <tr class="border-b border-[#1C1611]/15 text-[#655B51]">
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
          .map(
            (b) => `
          <tr class="border-b border-[#1C1611]/10 ${b.voided ? 'opacity-50 line-through' : ''}">
            <td class="py-2.5 pr-3">
              <strong class="block">${esc(b.billNo)}</strong>
              <span class="text-[10px] text-[#655B51]">${esc(formatDateTime(b.timestamp))}</span>
            </td>
            <td class="py-2.5 px-2">${esc(b.customerName || 'Guest')} | ${esc(b.vehicleNumber || '-')}</td>
            <td class="py-2.5 px-2">${esc(b.paymentMode)}</td>
            <td class="py-2.5 px-2 font-bold tabular-nums">${esc(formatINR(b.grandTotal))}</td>
            <td class="py-2.5 px-2 text-[#0F7648] font-semibold tabular-nums">${esc(formatINR(b.profit))}</td>
            <td class="py-2.5 pl-2 text-right space-x-2">
              <button type="button" data-bill-reprint="${esc(b.id)}" class="font-semibold text-[#1C1611] hover:underline">Reprint</button>
              <button type="button" data-bill-wa="${esc(b.id)}" class="font-semibold text-[#0F7648] hover:underline">WhatsApp</button>
              ${!b.voided ? `<button type="button" data-bill-void="${esc(b.id)}" class="font-semibold text-[#B42318] hover:underline">Void</button>` : '<span>Voided</span>'}
            </td>
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
  `;
}

// ---------------- SETTINGS & AUDIT TRAIL ----------------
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
  setVal('set-bay-cap', safeNum(s.defaultBayCapacity, SHOP_INFO.defaultBayCapacity));
  setVal('set-autolock', safeNum(s.autoLockMinutes, 15));
}

function renderAuditTrail() {
  const el = document.getElementById('audit-trail-list');
  if (!el) return;
  const list = safeStorage.get('pcg_audit_trail_v1', []);
  el.innerHTML = Array.isArray(list) && list.length
    ? list
        .map(
          (a) => `
        <div class="p-2 rounded-lg bg-white border border-[#1C1611]/10 flex items-center justify-between gap-2">
          <span><strong>${esc(a.action)}</strong>: ${esc(a.detail)}</span>
          <span class="text-[#655B51] shrink-0">${esc(formatDateTime(a.timestamp))}</span>
        </div>`
        )
        .join('')
    : '<p class="text-[#655B51]">No security events logged yet.</p>';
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

function openPartModal(existing = null) {
  const isNew = !existing;
  const supOptions = Object.values(state.suppliers || {})
    .map((s) => `<option value="${esc(s.id)}" ${existing?.supplierId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`)
    .join('');

  const catOptions = PART_CATEGORIES.filter((c) => c !== 'All')
    .map((c) => `<option value="${esc(c)}" ${existing?.category === c ? 'selected' : ''}>${esc(c)}</option>`)
    .join('');

  openEntityModal(
    isNew ? 'Add Spare Part / Accessory' : `Edit ${existing.name}`,
    `
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-[#655B51]">SKU *</label><input name="sku" required value="${esc(existing?.sku || generateCode('SKU'))}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Category *</label><select name="category" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white">${catOptions}</select></div>
      </div>
      <div><label class="text-xs font-semibold text-[#655B51]">Part Name *</label><input name="name" required value="${esc(existing?.name || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      <div><label class="text-xs font-semibold text-[#655B51]">Brand Compatibility</label><input name="brandCompatibility" value="${esc(existing?.brandCompatibility || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      <div class="grid grid-cols-4 gap-2">
        <div><label class="text-xs font-semibold text-[#655B51]">Cost ₹</label><input name="costingPrice" type="number" min="0" required value="${esc(existing?.costingPrice ?? 500)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Sell ₹</label><input name="sellingPrice" type="number" min="0" required value="${esc(existing?.sellingPrice ?? 900)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">MRP ₹</label><input name="mrp" type="number" min="0" value="${esc(existing?.mrp ?? 1200)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Stock</label><input name="stockQty" type="number" min="0" required value="${esc(existing?.stockQty ?? 5)}" class="w-full mt-1 px-2.5 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-[#655B51]">Low Stock Alert At</label><input name="lowStockThreshold" type="number" min="0" value="${esc(existing?.lowStockThreshold ?? 3)}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Supplier</label><select name="supplierId" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white"><option value="">Direct / Walk-in</option>${supOptions}</select></div>
      </div>
      <div><label class="text-xs font-semibold text-[#655B51]">Warranty Text</label><input name="warrantyText" value="${esc(existing?.warrantyText || '1-Year Genuine Warranty')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-[#655B51]">Image Path / URL</label><input name="image" value="${esc(existing?.image || 'assets/part-spares.jpg')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Or Upload Photo</label><input type="file" accept="image/*" data-upload-target="image" class="w-full mt-1 text-xs" /></div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-[#0F7648] text-white font-bold">${isNew ? 'Create Part' : 'Save Changes'}</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const data = {
        sku: String(fd.get('sku')).trim(),
        name: String(fd.get('name')).trim(),
        category: String(fd.get('category')).trim(),
        brandCompatibility: String(fd.get('brandCompatibility') || '').trim(),
        costingPrice: Math.max(0, safeNum(fd.get('costingPrice'), 0)),
        sellingPrice: Math.max(0, safeNum(fd.get('sellingPrice'), 0)),
        mrp: Math.max(0, safeNum(fd.get('mrp'), 0)),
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
  openEntityModal(
    isNew ? 'Add Wash / Coating Service' : `Edit ${existing.name}`,
    `
      <div><label class="text-xs font-semibold text-[#655B51]">Service Name *</label><input name="name" required value="${esc(existing?.name || '')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-[#655B51]">Category *</label><input name="category" required value="${esc(existing?.category || 'Coatings & Sealants')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Duration (Mins)</label><input name="durationMins" type="number" min="15" required value="${esc(existing?.durationMins ?? 60)}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      </div>
      <div><label class="text-xs font-semibold text-[#655B51]">Description</label><textarea name="description" rows="2" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white">${esc(existing?.description || '')}</textarea></div>
      <div class="grid grid-cols-4 gap-2">
        <div><label class="text-xs font-semibold text-[#655B51]">Hatch ₹</label><input name="Hatchback" type="number" min="0" required value="${esc(existing?.prices?.Hatchback ?? 499)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Sedan ₹</label><input name="Sedan" type="number" min="0" required value="${esc(existing?.prices?.Sedan ?? 599)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">SUV ₹</label><input name="SUV" type="number" min="0" required value="${esc(existing?.prices?.SUV ?? 699)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Luxury ₹</label><input name="Luxury" type="number" min="0" required value="${esc(existing?.prices?.Luxury ?? 999)}" class="w-full mt-1 px-2 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-[#655B51]">Image Path / URL</label><input name="image" value="${esc(existing?.image || 'assets/service-ceramic.jpg')}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div><label class="text-xs font-semibold text-[#655B51]">Or Upload Photo</label><input type="file" accept="image/*" data-upload-target="image" class="w-full mt-1 text-xs" /></div>
      </div>
      <button type="submit" class="w-full py-2.5 rounded-xl bg-[#1C1611] text-white font-bold">${isNew ? 'Create Service' : 'Save Changes'}</button>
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
      } else {
        state.services[existing.id] = { ...existing, ...data };
        syncUpdate(`services/${existing.id}`, data);
      }
      renderCatalogTables();
      renderPosCatalog();
      showToast('Service package synced live.', 'success');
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

  openEntityModal(
    mode === 'IN' ? 'Record Incoming Stock-In' : 'Record Manual Stock-Out',
    `
      <div><label class="text-xs font-semibold text-[#655B51]">Select Part *</label><select name="itemId" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white">${partOptions}</select></div>
      <div class="grid grid-cols-2 gap-3">
        <div><label class="text-xs font-semibold text-[#655B51]">Quantity *</label><input name="qty" type="number" min="1" required value="5" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        ${
          mode === 'IN'
            ? '<div><label class="text-xs font-semibold text-[#655B51]">Purchase Unit Cost (₹)</label><input name="unitCost" type="number" min="0" value="0" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>'
            : '<div><label class="text-xs font-semibold text-[#655B51]">Reason</label><input name="reason" value="Workshop Fitment / Damage" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>'
        }
      </div>
      <div><label class="text-xs font-semibold text-[#655B51]">${mode === 'IN' ? 'Supplier & Invoice Ref' : 'Note'}</label><input name="note" placeholder="${mode === 'IN' ? 'e.g., Deccan Spares Inv #412' : 'e.g., Used on bay vehicle'}" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
      <button type="submit" class="w-full py-2.5 rounded-xl ${mode === 'IN' ? 'bg-[#0F7648]' : 'bg-[#1C1611]'} text-white font-bold">${mode === 'IN' ? 'Confirm Stock-In' : 'Confirm Stock-Out'}</button>
    `,
    (form) => {
      const fd = new FormData(form);
      const itemId = String(fd.get('itemId'));
      const item = state.inventory[itemId];
      if (!item) return;
      const qty = Math.max(1, safeNum(fd.get('qty'), 1));
      const delta = mode === 'IN' ? qty : -qty;
      const nextQty = Math.max(0, safeNum(item.stockQty, 0) + delta);
      const patch = { stockQty: nextQty };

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

      const logRes = syncPushWithId('stockLogs', {
        itemId,
        itemName: item.name,
        type: mode,
        qtyDelta: delta,
        unitCost,
        supplier: mode === 'IN' ? String(fd.get('note') || '') : '',
        note: String(fd.get('note') || fd.get('reason') || `${mode} Adjustment`),
        timestamp: Date.now()
      });
      state.stockLogs[logRes.id] = logRes.payload;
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
  renderBookingsAndOrders();
  renderCatalogTables();
  renderStockSection();
  renderBillsHistory();
  renderSettingsForm();
  renderAuditTrail();
  if (state.activeTab === 'analytics') renderAnalytics();
}

// ---------------- EVENT BINDINGS ----------------
function bindEvents() {
  document.querySelectorAll('.admin-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('pos-search')?.addEventListener('input', (e) => {
    state.posSearch = e.target.value || '';
    renderPosCatalog();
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
      const price = getServicePrice(srv, state.posVehicle);
      state.posCart.push({
        id: srv.id,
        kind: 'service',
        name: `${srv.name} (${state.posVehicle})`,
        qty: 1,
        unitPrice: price,
        unitCost: Math.round(price * 0.25)
      });
    } else if (kind === 'part' && state.inventory[id]) {
      const item = state.inventory[id];
      const existing = state.posCart.find((l) => l.kind === 'part' && l.id === id);
      const maxStock = safeNum(item.stockQty, 0);
      if (existing) {
        if (existing.qty >= maxStock) {
          showToast(`Only ${maxStock} units in stock.`, 'warning');
          return;
        }
        existing.qty += 1;
      } else {
        state.posCart.push({
          id: item.id,
          kind: 'part',
          name: item.name,
          qty: 1,
          unitPrice: safeNum(item.sellingPrice, 0),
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
        <div><label class="text-xs font-semibold text-[#655B51]">Description *</label><input name="name" required placeholder="e.g., Custom Wiring / Alignment" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-xs font-semibold text-[#655B51]">Amount (₹) *</label><input name="price" type="number" min="1" required value="500" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
          <div><label class="text-xs font-semibold text-[#655B51]">Est. Cost (₹)</label><input name="cost" type="number" min="0" value="150" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-[#1C1611] text-white font-bold">Add to POS Bill</button>
      `,
      (form) => {
        const fd = new FormData(form);
        state.posCart.push({
          id: generateCode('CUS'),
          kind: 'custom',
          name: String(fd.get('name')).trim(),
          qty: 1,
          unitPrice: Math.max(0, safeNum(fd.get('price'), 0)),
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

  document.getElementById('entity-modal-form')?.addEventListener('change', (e) => {
    const fileInp = e.target.closest('input[type="file"][data-upload-target]');
    if (!fileInp || !fileInp.files?.[0]) return;
    const file = fileInp.files[0];
    if (file.size > 1024 * 1024) {
      showToast('Please choose an image smaller than 1 MB for fast Firebase sync.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const targetName = fileInp.dataset.uploadTarget;
      const urlInput = fileInp.form?.querySelector(`[name="${targetName}"]`);
      if (urlInput && typeof reader.result === 'string') {
        urlInput.value = reader.result;
        showToast('Photo loaded as Base64 for live catalog sync.', 'success');
      }
    };
    reader.readAsDataURL(file);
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

  // Analytics period & export
  document.querySelectorAll('.ana-period-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.anaPeriod = btn.dataset.period || '30d';
      renderAnalytics();
    });
  });
  document.getElementById('ana-export-csv-btn')?.addEventListener('click', () => {
    downloadTextFile(`pushpa-car-gallery-bills-${getTodayDateKey()}.csv`, buildCsvBackup(), 'text/csv;charset=utf-8');
    showToast('Excel-ready CSV exported.', 'success');
  });

  // Bookings & Orders actions
  document.getElementById('admin-bookings-list')?.addEventListener('click', (e) => {
    const stageBtn = e.target.closest('[data-bkg-stage]');
    const posBtn = e.target.closest('[data-bkg-pos]');
    if (stageBtn) {
      const [id, nextStage] = stageBtn.dataset.bkgStage.split(':');
      if (state.bookings[id]) {
        state.bookings[id].status = nextStage;
        syncUpdate(`bookings/${id}`, { status: nextStage });
        renderBookingsAndOrders();
        showToast(`Booking updated to ${nextStage}`, 'success');
      }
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
          const price = getServicePrice(srv, state.posVehicle);
          state.posCart.push({ id: srv.id, kind: 'service', name: `${srv.name} (${state.posVehicle})`, qty: 1, unitPrice: price, unitCost: Math.round(price * 0.25) });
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

  document.getElementById('admin-orders-list')?.addEventListener('click', (e) => {
    const posBtn = e.target.closest('[data-order-pos]');
    const doneBtn = e.target.closest('[data-order-done]');
    if (posBtn) {
      const o = state.orders[posBtn.dataset.orderPos];
      if (!o) return;
      if (document.getElementById('pos-cust-name')) document.getElementById('pos-cust-name').value = o.customerName || '';
      if (document.getElementById('pos-cust-phone')) document.getElementById('pos-cust-phone').value = o.phone || '';
      (o.items || []).forEach((it) => {
        state.posCart.push({ id: it.id, kind: 'part', name: it.name, qty: it.qty, unitPrice: it.unitPrice, unitCost: it.unitCost || 0 });
      });
      switchTab('pos');
      renderPosCart();
    } else if (doneBtn) {
      const id = doneBtn.dataset.orderDone;
      if (state.orders[id]) {
        state.orders[id].status = 'Completed';
        syncUpdate(`orders/${id}`, { status: 'Completed' });
        renderBookingsAndOrders();
      }
    }
  });

  // Catalog CRUD & 1-click Seed
  document.getElementById('seed-catalog-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Seed Pushpa Car Gallery Catalog?',
      message: 'This populates the default Khammam wash/detailing services, 16 spare parts, 4 suppliers, and demo activity into Firebase RTDB.',
      confirmLabel: 'Seed Catalog'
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

  document.getElementById('add-service-btn')?.addEventListener('click', () => openServiceModal(null));
  document.getElementById('add-part-btn')?.addEventListener('click', () => openPartModal(null));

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
      const ok = await openConfirmModal({ title: 'Delete Service?', message: 'This service will be removed from both Customer and POS catalogs.', confirmLabel: 'Delete', destructive: true });
      if (ok) {
        delete state.services[id];
        syncRemove(`services/${id}`);
        renderCatalogTables();
        renderPosCatalog();
      }
    }
  });

  document.getElementById('catalog-parts-table')?.addEventListener('change', (e) => {
    const inp = e.target.closest('[data-inline-part]');
    if (!inp) return;
    const [id, field] = inp.dataset.inlinePart.split(':');
    const val = Math.max(0, safeNum(inp.value, 0));
    if (state.inventory[id]) {
      state.inventory[id][field] = val;
      syncUpdate(`inventory/${id}`, { [field]: val });
      renderPosCatalog();
      renderStockSection();
      showToast(`Updated ${field} live.`, 'success');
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
      const ok = await openConfirmModal({ title: 'Delete Spare Part?', message: 'Remove this spare part permanently from inventory?', confirmLabel: 'Delete', destructive: true });
      if (ok) {
        delete state.inventory[id];
        syncRemove(`inventory/${id}`);
        renderCatalogTables();
        renderPosCatalog();
      }
    }
  });

  // Stock & Suppliers
  document.getElementById('open-stock-in-btn')?.addEventListener('click', () => openStockMovementModal('IN'));
  document.getElementById('open-stock-out-btn')?.addEventListener('click', () => openStockMovementModal('OUT'));
  document.getElementById('add-supplier-btn')?.addEventListener('click', () => {
    openEntityModal(
      'Add Spare Parts Supplier',
      `
        <div><label class="text-xs font-semibold text-[#655B51]">Company Name *</label><input name="name" required class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-xs font-semibold text-[#655B51]">Contact Person</label><input name="contact" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
          <div><label class="text-xs font-semibold text-[#655B51]">Phone *</label><input name="phone" required class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="text-xs font-semibold text-[#655B51]">City</label><input name="city" value="Hyderabad" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
          <div><label class="text-xs font-semibold text-[#655B51]">Categories</label><input name="categories" class="w-full mt-1 px-3 py-2 rounded-xl border border-[#1C1611]/15 bg-white" /></div>
        </div>
        <button type="submit" class="w-full py-2.5 rounded-xl bg-[#0F7648] text-white font-bold">Save Supplier</button>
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

  // Bills & Safe Clearance
  document.getElementById('bills-search')?.addEventListener('input', (e) => {
    state.billsSearch = e.target.value || '';
    renderBillsHistory();
  });
  document.getElementById('export-csv-btn')?.addEventListener('click', () => {
    downloadTextFile(`pushpa-car-gallery-bills-${getTodayDateKey()}.csv`, buildCsvBackup(), 'text/csv;charset=utf-8');
    showToast('CSV exported.', 'success');
  });
  document.getElementById('export-json-btn')?.addEventListener('click', () => {
    downloadFullBackups();
    showToast('JSON & CSV backups downloaded.', 'success');
  });

  document.getElementById('clear-bills-btn')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Backup & Clear Bills History',
      message: 'This will automatically download full CSV + JSON backups first, then clear finalized bills and stock logs.',
      confirmLabel: 'Download Backup & Clear',
      destructive: true,
      requirePin: true,
      verifyPinFn: verifyAdminPin
    });
    if (!ok) return;
    downloadFullBackups();
    state.bills = {};
    state.stockLogs = {};
    syncSet('bills', {});
    syncSet('stockLogs', {});
    logAuditEvent('BILLS_CLEARED', 'PIN-verified clearance executed after auto-backup');
    renderBillsHistory();
    renderStockSection();
    renderAuditTrail();
    showToast('Backup downloaded and bills cleared.', 'success');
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
          const nextQty = safeNum(item.stockQty, 0) + safeNum(it.qty, 1);
          item.stockQty = nextQty;
          syncUpdate(`inventory/${it.id}`, { stockQty: nextQty });
        }
      });
      logAuditEvent('BILL_VOIDED', `${b.billNo} voided with stock restoration`);
      renderBillsHistory();
      renderPosCatalog();
      renderStockSection();
      renderAuditTrail();
      showToast(`Voided ${b.billNo} and restored stock.`, 'warning');
    }
  });

  // Settings Form
  document.getElementById('settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const newPin = document.getElementById('set-new-pin')?.value.trim() || '';
    const patch = {
      shopName: document.getElementById('set-shop-name')?.value.trim() || SHOP_INFO.name,
      proprietor: document.getElementById('set-proprietor')?.value.trim() || SHOP_INFO.proprietor,
      phone: document.getElementById('set-phone')?.value.trim() || SHOP_INFO.phone,
      upiId: document.getElementById('set-upi')?.value.trim() || SHOP_INFO.upiId,
      gstin: (document.getElementById('set-gstin')?.value.trim() || '').toUpperCase(),
      defaultBayCapacity: Math.max(1, safeNum(document.getElementById('set-bay-cap')?.value, 2)),
      autoLockMinutes: Math.max(1, safeNum(document.getElementById('set-autolock')?.value, 15))
    };
    if (newPin.length >= 4) {
      patch.adminPinHash = await sha256Hex(newPin);
      logAuditEvent('PIN_CHANGED', 'Admin PIN updated');
    }
    state.settings = { ...state.settings, ...patch };
    syncUpdate('settings', patch);
    if (document.getElementById('set-new-pin')) document.getElementById('set-new-pin').value = '';
    resetInactivityTimer();
    renderAuditTrail();
    showToast('Shop settings saved to Firebase.', 'success');
  });
}

// ---------------- FIREBASE SUBSCRIPTIONS ----------------
function initSubscriptions() {
  subscribeConnectionStatus(({ online, pendingWrites }) => {
    const pill = document.getElementById('sync-status-pill');
    if (!pill) return;
    pill.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = `w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-400' : 'bg-amber-400'}`;
    const txt = document.createElement('span');
    txt.textContent = online
      ? pendingWrites > 0
        ? `Syncing (${pendingWrites})`
        : 'Live Synced'
      : `Offline Cache (${pendingWrites} queued)`;
    pill.className = `inline-flex items-center gap-1.5 ${online ? 'text-emerald-300' : 'text-amber-300'}`;
    pill.appendChild(dot);
    pill.appendChild(txt);
    if (online && pendingWrites > 0) flushOfflineQueue();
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

  subscribeNode('suppliers', (data) => {
    state.suppliers = data && Object.keys(data).length ? data : { ...DEFAULT_SUPPLIERS };
    renderStockSection();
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
}

boot();
