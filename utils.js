// Pushpa Car Gallery - Shared Security, Formatting, Storage, Modal & Payment Utilities

export const SHOP_INFO = Object.freeze({
  name: 'Pushpa Car Gallery',
  proprietor: 'Vijay',
  address: '11-10-694/7, Bypass Road, Beside TVS Vajra Showroom, Near New Bus Stand, Raparthi Nagar, Khammam, Telangana 507002',
  shortAddress: 'Bypass Road, Near New Bus Stand, Raparthi Nagar, Khammam',
  phone: '+91 98480 88319',
  phoneDigits: '919848088319',
  upiId: '9848088319@ybl',
  mapsUrl: 'https://maps.google.com/maps?cid=5094792611686717263',
  hoursWeekday: 'Mon-Fri & Sun: 9:00 AM - 10:00 PM',
  hoursSaturday: 'Saturday: 10:00 AM - 10:00 PM',
  devUrl: 'https://catb12345612-ai.github.io/Syed-Zeeshaan-Ali-High-Fledged-Engineering-And-Digital-Tech-Solutions-Site/',
  devCreditText: 'Developed by @syedzeeshaanali07',
  defaultPin: '8319',
  defaultBayCapacity: 2,
  defaultGstin: '36AABFP8319K1Z2'
});

export const VEHICLE_TYPES = ['Hatchback', 'Sedan', 'SUV', 'Luxury'];

export const PART_CATEGORIES = [
  'All',
  'Seat Covers',
  '7D/9D Mats',
  'LED & Lighting',
  'Android Stereos',
  'Dash Cams',
  'Filters & Brakes',
  'Car Care & Perfumes',
  'Exterior Styling'
];

export const WASH_STAGES = ['Booked', 'In Bay', 'Polishing & QC', 'Ready'];

export const TIME_SLOTS = [
  { key: '09:00', label: '9:00 AM', hour: 9 },
  { key: '10:00', label: '10:00 AM', hour: 10 },
  { key: '11:00', label: '11:00 AM', hour: 11 },
  { key: '12:00', label: '12:00 PM', hour: 12 },
  { key: '13:00', label: '1:00 PM', hour: 13 },
  { key: '14:00', label: '2:00 PM', hour: 14 },
  { key: '15:00', label: '3:00 PM', hour: 15 },
  { key: '16:00', label: '4:00 PM', hour: 16 },
  { key: '17:00', label: '5:00 PM', hour: 17 },
  { key: '18:00', label: '6:00 PM', hour: 18 },
  { key: '19:00', label: '7:00 PM', hour: 19 },
  { key: '20:00', label: '8:00 PM', hour: 20 },
  { key: '21:00', label: '9:00 PM', hour: 21 }
];

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

/** Strict HTML-escape helper for every dynamic string interpolated into markup. */
export function esc(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

/** Allow only safe image/external URLs; reject javascript:, vbscript:, or unsafe data URIs. */
export function sanitizeUrl(url, fallback = 'pushpacarlogo.jpg') {
  if (typeof url !== 'string') return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('data:text/')
  ) {
    return fallback;
  }
  if (
    trimmed.startsWith('assets/') ||
    trimmed.startsWith('./') ||
    trimmed === 'pushpacarlogo.jpg' ||
    trimmed === 'dev-logo.png.png' ||
    trimmed === 'Man_washing_sports_car_a06be916_1080p.mp4' ||
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=]+$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return fallback;
}

/** Guarded localStorage wrapper so private browsing or quota errors never crash checkout. */
export const safeStorage = {
  get(key, fallback = null) {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw === null) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  },
  remove(key) {
    try {
      window.localStorage.removeItem(key);
      return true;
    } catch {
      return false;
    }
  }
};

export function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function safeDiv(numerator, denominator, fallback = 0) {
  const num = safeNum(numerator, 0);
  const den = safeNum(denominator, 0);
  if (den === 0) return fallback;
  const result = num / den;
  return Number.isFinite(result) ? result : fallback;
}

export function formatINR(amount) {
  const n = Math.round(safeNum(amount, 0));
  return '₹' + n.toLocaleString('en-IN');
}

export function formatINRDecimal(amount) {
  const n = safeNum(amount, 0);
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function normalizePhoneDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return '91' + digits;
  return digits;
}

export function buildWhatsAppUrl(phone, message) {
  const cleanDigits = normalizePhoneDigits(phone || SHOP_INFO.phoneDigits);
  return `https://wa.me/${cleanDigits}?text=${encodeURIComponent(String(message || ''))}`;
}

export function buildUpiUri({ vpa = SHOP_INFO.upiId, name = SHOP_INFO.name, amount = 0, note = 'Pushpa Car Gallery' }) {
  const safeAmount = Math.max(0, safeNum(amount, 0)).toFixed(2);
  const params = new URLSearchParams({
    pa: vpa,
    pn: name,
    am: safeAmount,
    cu: 'INR',
    tn: note
  });
  return `upi://pay?${params.toString()}`;
}

/** Deterministic SHA-256 hex digest with fallback for non-secure contexts. */
export async function sha256Hex(input) {
  const text = String(input || '');
  try {
    const cryptoObj = globalThis.crypto;
    if (cryptoObj && cryptoObj.subtle) {
      const data = new TextEncoder().encode(text);
      const hashBuffer = await cryptoObj.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall through to deterministic FNV-1a mix below when SubtleCrypto is unavailable
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function getTodayDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getNextDays(count = 15) {
  const days = [];
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  for (let i = 0; i < count; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    days.push({
      key: getTodayDateKey(d),
      dayLabel: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : dayNames[d.getDay()],
      dateNum: d.getDate(),
      monthLabel: monthNames[d.getMonth()],
      dayOfWeek: d.getDay()
    });
  }
  return days;
}

export function isShopOpenNow(now = new Date()) {
  const day = now.getDay(); // 6 = Saturday
  const hour = now.getHours();
  const openHour = day === 6 ? 10 : 9;
  const closeHour = 22;
  return hour >= openHour && hour < closeHour;
}

export function formatDateTime(ts) {
  if (!ts) return '-';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

export function generateCode(prefix = 'PCG') {
  const rand = Math.floor(1000 + Math.random() * 9000);
  const stamp = String(Date.now()).slice(-4);
  return `${prefix}-${stamp}${rand}`;
}

/** Render a crisp QR code synchronously into a container element using QRCode.js if loaded, with SVG fallback. */
export function renderQrCode(container, text, size = 160, darkColor = '#1C1611') {
  if (!container) return;
  container.innerHTML = '';
  if (typeof window.QRCode === 'function') {
    try {
      new window.QRCode(container, {
        text: String(text || ''),
        width: size,
        height: size,
        colorDark: darkColor,
        colorLight: '#ffffff',
        correctLevel: window.QRCode.CorrectLevel.M
      });
      return;
    } catch {
      // Fallback below
    }
  }
  const box = document.createElement('div');
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  box.className = 'flex flex-col items-center justify-center border border-black/20 bg-white p-2 text-center text-[10px] text-neutral-700 rounded';
  const label = document.createElement('span');
  label.textContent = 'UPI QR Ready (Scan / Pay at 9848088319@ybl)';
  box.appendChild(label);
  container.appendChild(box);
}

/** Bounded security & financial audit trail (capped at 100 entries). */
export function logAuditEvent(action, detail = '') {
  const key = 'pcg_audit_trail_v1';
  const list = safeStorage.get(key, []);
  const next = Array.isArray(list) ? list : [];
  next.unshift({
    id: generateCode('AUD'),
    action: String(action || 'EVENT'),
    detail: String(detail || ''),
    timestamp: Date.now()
  });
  safeStorage.set(key, next.slice(0, 100));
}

/** Subtle Web Audio API chime for incoming bookings/orders. */
export function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const playTone = (freq, start, duration) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };
    playTone(587.33, now, 0.16);
    playTone(880, now + 0.14, 0.24);
  } catch {
    // Ignore audio context restrictions before user gesture
  }
}

/** Non-blocking toast stack (replaces native alert). */
export function showToast(message, type = 'info') {
  let container = document.getElementById('pcg-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'pcg-toast-container';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const palette = {
    success: 'background:#0F7648; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);',
    error: 'background:#B42318; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);',
    warning: 'background:#9A7222; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);',
    info: 'background:#1C1611; color:#FAF8F4; border:1px solid rgba(201,154,59,0.45);'
  };

  const toast = document.createElement('div');
  toast.className = 'toast-item';
  toast.setAttribute('style', palette[type] || palette.info);

  const iconSvg =
    type === 'success'
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>'
      : type === 'error'
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';

  const iconWrap = document.createElement('span');
  iconWrap.innerHTML = iconSvg;
  const textSpan = document.createElement('span');
  textSpan.textContent = String(message || '');
  toast.appendChild(iconWrap);
  toast.appendChild(textSpan);
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
    window.setTimeout(() => toast.remove(), 200);
  }, 3600);
}

/** In-page confirmation modal (replaces native confirm/prompt with optional PIN verification). */
export function openConfirmModal({
  title = 'Confirm Action',
  message = '',
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  requirePin = false,
  verifyPinFn = null
}) {
  return new Promise((resolve) => {
    const existing = document.getElementById('pcg-confirm-modal');
    if (existing) existing.remove();

    const backdrop = document.createElement('div');
    backdrop.id = 'pcg-confirm-modal';
    backdrop.className = 'fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'w-full max-w-md rounded-2xl bg-[#FFFCF6] text-[#1C1611] border border-[#1C1611]/15 shadow-2xl p-6';

    const titleEl = document.createElement('h3');
    titleEl.className = 'font-display text-2xl font-semibold tracking-tight text-[#1C1611]';
    titleEl.textContent = title;

    const msgEl = document.createElement('p');
    msgEl.className = 'mt-2 text-sm text-[#655B51] leading-relaxed';
    msgEl.textContent = message;

    card.appendChild(titleEl);
    card.appendChild(msgEl);

    let pinInput = null;
    let pinErr = null;
    if (requirePin) {
      const pinWrap = document.createElement('div');
      pinWrap.className = 'mt-4';
      const pinLabel = document.createElement('label');
      pinLabel.className = 'block text-xs font-semibold uppercase tracking-wider text-[#655B51] mb-1.5';
      pinLabel.textContent = 'Enter Admin PIN to Authorize';
      pinInput = document.createElement('input');
      pinInput.type = 'password';
      pinInput.inputMode = 'numeric';
      pinInput.maxLength = 12;
      pinInput.placeholder = 'Enter Admin PIN';
      pinInput.className = 'w-full rounded-xl border border-[#1C1611]/20 bg-white px-3.5 py-2.5 text-sm text-[#1C1611] focus:outline-none focus:border-[#C99A3B]';
      pinErr = document.createElement('p');
      pinErr.className = 'mt-1.5 text-xs text-[#B42318] hidden';
      pinWrap.appendChild(pinLabel);
      pinWrap.appendChild(pinInput);
      pinWrap.appendChild(pinErr);
      card.appendChild(pinWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'mt-6 flex items-center justify-end gap-3';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'px-4 py-2 rounded-xl border border-[#1C1611]/20 text-sm font-medium text-[#1C1611] hover:bg-[#F1ECE2] transition-colors';
    cancelBtn.textContent = cancelLabel;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = destructive
      ? 'px-4 py-2 rounded-xl bg-[#B42318] text-white text-sm font-semibold hover:bg-[#911B12] transition-colors'
      : 'px-4 py-2 rounded-xl bg-[#0F7648] text-white text-sm font-semibold hover:bg-[#0B5D38] transition-colors';
    confirmBtn.textContent = confirmLabel;

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    card.appendChild(actions);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);

    const close = (result) => {
      backdrop.remove();
      resolve(result);
    };

    cancelBtn.addEventListener('click', () => close(false));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(false);
    });

    confirmBtn.addEventListener('click', async () => {
      if (requirePin && verifyPinFn) {
        const entered = pinInput ? pinInput.value.trim() : '';
        const ok = await verifyPinFn(entered);
        if (!ok) {
          if (pinErr) {
            pinErr.textContent = 'Incorrect Admin PIN. Please verify and try again.';
            pinErr.classList.remove('hidden');
          }
          return;
        }
      }
      close(true);
    });

    if (pinInput) {
      window.setTimeout(() => pinInput.focus(), 40);
    } else {
      window.setTimeout(() => confirmBtn.focus(), 40);
    }
  });
}

/** Download a JSON or CSV/Spreadsheet file reliably without external dependencies. */
export function downloadTextFile(filename, content, mimeType = 'application/json') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
