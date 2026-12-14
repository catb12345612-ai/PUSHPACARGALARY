// Pushpa Car Gallery - Shared Security, Formatting, Storage, Modal, Image & Review Utilities

export const SHOP_INFO = Object.freeze({
  name: 'Pushpa Car Gallery',
  proprietor: 'Vijay',
  address: '11-10-694/7, Bypass Road, Beside TVS Vajra Showroom, Near New Bus Stand, Raparthi Nagar, Khammam, Telangana 507002',
  shortAddress: 'Bypass Road, Near New Bus Stand, Raparthi Nagar, Khammam',
  phone: '+91 98480 88319',
  phoneDigits: '919848088319',
  upiId: '9848088319@ybl',
  mapsUrl: 'https://maps.google.com/maps?cid=5094792611686717263',
  googleReviewUrl: 'https://maps.google.com/maps?cid=5094792611686717263',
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
  'Spare Parts',
  'Accessories',
  'Car Wash',
  'Detailing',
  'Oils/Fluids',
  'Seat Covers',
  '7D/9D Mats',
  'LED & Lighting',
  'Android Stereos',
  'Dash Cams',
  'Filters & Brakes',
  'Car Care & Perfumes',
  'Exterior Styling'
];

export const ADMIN_ITEM_CATEGORIES = [
  'Spare Parts',
  'Accessories',
  'Car Wash',
  'Detailing',
  'Oils/Fluids',
  'Seat Covers',
  '7D/9D Mats',
  'LED & Lighting',
  'Android Stereos',
  'Dash Cams',
  'Filters & Brakes',
  'Car Care & Perfumes',
  'Exterior Styling'
];

export const STUDIO_PRESET_IMAGES = [
  { label: 'Ceramic Coating Bay', url: 'assets/service-ceramic.jpg' },
  { label: 'TPU PPF Studio', url: 'assets/service-ppf.jpg' },
  { label: 'Luxury Seat Covers & Mats', url: 'assets/part-interior.jpg' },
  { label: 'LED & Lighting Kit', url: 'assets/part-led.jpg' },
  { label: 'Android Stereo & Dash Cam', url: 'assets/part-stereo.jpg' },
  { label: 'OEM Spares & Filters', url: 'assets/part-spares.jpg' },
  { label: 'Pushpa Studio Crest', url: 'pushpacarlogo.jpg' }
];

export const WASH_STAGES = [
  'Queued',
  'Foam Wash / Service In Progress',
  'Drying & Detailing',
  'Quality Check',
  'Ready for Pickup',
  'Delivered'
];

export const LEGACY_STAGE_MAP = {
  Booked: 'Queued',
  'In Bay': 'Foam Wash / Service In Progress',
  'Polishing & QC': 'Drying & Detailing',
  Ready: 'Ready for Pickup'
};

export function normalizeWashStage(stage) {
  if (WASH_STAGES.includes(stage)) return stage;
  return LEGACY_STAGE_MAP[stage] || 'Queued';
}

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
    trimmed.startsWith('/') ||
    trimmed === 'pushpacarlogo.jpg' ||
    trimmed === 'dev-logo.png.png' ||
    trimmed === 'Man_washing_sports_car_a06be916_1080p.mp4' ||
    /^https?:\/\//i.test(trimmed) ||
    /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(trimmed)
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

export function computeDiscountedPrice(basePrice, discountType = 'none', discountValue = 0) {
  const base = Math.max(0, safeNum(basePrice, 0));
  const val = Math.max(0, safeNum(discountValue, 0));
  if (base <= 0 || val <= 0 || discountType === 'none') {
    return { originalPrice: base, finalPrice: base, savings: 0, discountPct: 0 };
  }
  let savings = 0;
  if (discountType === 'pct') {
    savings = Math.round((base * Math.min(100, val)) / 100);
  } else if (discountType === 'flat') {
    savings = Math.min(base, Math.round(val));
  }
  const finalPrice = Math.max(0, base - savings);
  const discountPct = Math.round(safeDiv(savings * 100, base, 0));
  return { originalPrice: base, finalPrice, savings, discountPct };
}

export function computeMarginPct(sellingPrice, costPrice) {
  const sell = Math.max(0, safeNum(sellingPrice, 0));
  const cost = Math.max(0, safeNum(costPrice, 0));
  if (sell <= 0) return 0;
  return Math.round(safeDiv((sell - cost) * 100, sell, 0) * 10) / 10;
}

export function isOfferActiveToday(offer, dateKey = getTodayDateKey()) {
  if (!offer || offer.active === false) return false;
  const start = String(offer.startDate || '').trim();
  const end = String(offer.endDate || '').trim();
  if (start && dateKey < start) return false;
  if (end && dateKey > end) return false;
  return true;
}

export function computeEffectiveOfferPrice(basePrice, item, itemKind = 'part', offersMap = {}) {
  const base = Math.max(0, safeNum(basePrice, 0));
  const itemDisc = computeDiscountedPrice(base, item?.discountType || 'none', item?.discountValue || 0);
  let best = {
    originalPrice: base,
    finalPrice: itemDisc.finalPrice,
    savings: itemDisc.savings,
    discountPct: itemDisc.discountPct,
    badgeText:
      itemDisc.savings > 0
        ? item?.discountType === 'pct'
          ? `${Math.min(100, Math.round(safeNum(item.discountValue, 0)))}% OFF`
          : `SAVE ${formatINR(itemDisc.savings)}`
        : '',
    offerTitle: ''
  };

  const today = getTodayDateKey();
  const activeOffers = Object.values(offersMap || {}).filter((o) => isOfferActiveToday(o, today));
  for (const offer of activeOffers) {
    const scope = offer.scope || 'all';
    const targetVal = String(offer.targetValue || '').trim();
    let matches = false;
    if (scope === 'all') matches = true;
    else if (scope === 'category' && targetVal && String(item?.category || '').toLowerCase() === targetVal.toLowerCase()) matches = true;
    else if (scope === 'item' && targetVal && item?.id === targetVal) matches = true;
    else if (scope === 'kind' && targetVal === itemKind) matches = true;

    if (!matches) continue;
    let candidateFinal = base;
    if (offer.offerType === 'pct') {
      candidateFinal = computeDiscountedPrice(base, 'pct', offer.value).finalPrice;
    } else if (offer.offerType === 'flat') {
      candidateFinal = computeDiscountedPrice(base, 'flat', offer.value).finalPrice;
    } else if (offer.offerType === 'combo' && safeNum(offer.comboPrice, 0) > 0 && scope === 'item') {
      candidateFinal = Math.min(base, Math.round(safeNum(offer.comboPrice, base)));
    }
    if (candidateFinal < best.finalPrice) {
      const savings = Math.max(0, base - candidateFinal);
      const pct = Math.round(safeDiv(savings * 100, base, 0));
      best = {
        originalPrice: base,
        finalPrice: candidateFinal,
        savings,
        discountPct: pct,
        badgeText:
          offer.offerType === 'pct'
            ? `${Math.min(100, Math.round(safeNum(offer.value, 0)))}% OFF`
            : offer.offerType === 'combo'
              ? `COMBO ${formatINR(candidateFinal)}`
              : `SAVE ${formatINR(savings)}`,
        offerTitle: offer.title || ''
      };
    }
  }
  return best;
}

export function formatDurationMMSS(ms) {
  const totalSec = Math.max(0, Math.floor(safeNum(ms, 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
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

/** Compress any browser image File to a crisp JPEG/WebP Data URL (handles >10MB phone photos). */
export function compressImageFile(file, maxDim = 960, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const out = canvas.toDataURL('image/jpeg', quality);
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/** Smart uploader: compresses photo cleanly and persists on Node /api/upload if available, else returns compressed Data URL. */
export async function uploadImageSmart(file, actor = 'Admin') {
  const compressedDataUrl = await compressImageFile(file, 1080, 0.84);
  try {
    const res = await fetch('/api/upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name || 'studio-photo.jpg',
        dataUrl: compressedDataUrl,
        actor
      })
    });
    if (res.ok) {
      const json = await res.json();
      if (json && json.ok && json.url) {
        return { url: json.url, storedOnServer: true };
      }
    }
  } catch {
    // Static mode fallback uses compressed Data URL directly
  }
  return { url: compressedDataUrl, storedOnServer: false };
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

/** Local audit cache helper (paired with backend sync in firebase-config.js). */
export function logAuditEvent(action, detail = '', meta = {}) {
  const key = 'pcg_audit_trail_v1';
  const list = safeStorage.get(key, []);
  const next = Array.isArray(list) ? list : [];
  const entry = {
    id: generateCode('AUD'),
    action: String(action || 'EVENT'),
    category: String(meta.category || 'SYSTEM'),
    detail: String(detail || ''),
    actor: String(meta.actor || 'Admin'),
    before: meta.before ?? null,
    after: meta.after ?? null,
    timestamp: Date.now()
  };
  next.unshift(entry);
  safeStorage.set(key, next.slice(0, 100));
  return entry;
}

/** Client-side unlimited review comment generator (used when backend API is unavailable or for instant previews). */
const LOCAL_NAMES = [
  'Srinivas Rao', 'Karthik Reddy', 'Mahesh Babu K', 'Ananya Sharma', 'Venkatesh G',
  'Ravi Teja M', 'Deepika Nair', 'Harish Kumar', 'Nagarjuna V', 'Srikanth P',
  'Lakshmi Narayana', 'Sai Kiran', 'Praveen Chowdary', 'Divya Sree', 'Ramesh Babu'
];
const LOCAL_LOCALITIES = [
  'Bypass Road, Khammam', 'Raparthi Nagar', 'Wyra Road, Khammam', 'Mamatha Hospital Road',
  'Srinagar Colony, Khammam', 'Near New Bus Stand', 'VDOs Colony, Khammam', 'Kaviraj Nagar'
];
const LOCAL_VEHICLES = [
  'Hyundai Creta SX', 'Maruti Swift ZXi', 'Maruti Baleno Alpha', 'Tata Nexon XZ+',
  'Mahindra Scorpio-N', 'Toyota Innova Crysta', 'Kia Seltos HTX', 'Maruti Brezza ZXi+'
];
const LOCAL_INTROS = {
  'Foam Wash': [
    'Visited Pushpa Car Gallery for a snow foam wash on my {vehicle}',
    'Took my {vehicle} to the Bypass Road bay for a signature foam wash',
    'Regularly bring my {vehicle} here for deep snow foam wash and interior vacuum'
  ],
  '9H Ceramic': [
    'Got the 9H Nano Ceramic coating done on my {vehicle} at Pushpa Car Gallery',
    'Booked the 9H Ceramic shield package for my {vehicle} in Khammam',
    'Completed 2-stage paint correction and 9H ceramic coating on my {vehicle}'
  ],
  'TPU PPF': [
    'Installed self-healing TPU PPF on my {vehicle} at Pushpa Car Gallery',
    'Protected my {vehicle} front bumper and bonnet with 8-mil TPU PPF here',
    'Cleanest dust-controlled TPU PPF bay in Khammam for my {vehicle}'
  ],
  'Interior Spa': [
    'Booked luxury cabin deep spa and AC steam sanitization for my {vehicle}',
    'Got full leather conditioning and interior steam clean on my {vehicle}',
    'My {vehicle} cabin feels factory-fresh after Pushpa Car Gallery interior spa'
  ],
  'Seat Covers & Mats': [
    'Upgraded my {vehicle} with quilted Nappa seat covers and 7D diamond mats here',
    'Got custom-fit 7D floor mats and tailored seat covers fitted for my {vehicle}'
  ],
  'LED & Stereos': [
    'Installed 150W dual-copper LED headlights and a QLED Android stereo in my {vehicle}',
    'Got a 9-inch CarPlay stereo and dual dash cam wired cleanly in my {vehicle}'
  ],
  'Genuine Spares': [
    'Picked up Maruti Suzuki genuine filter kits and Bosch brake pads for my {vehicle}',
    'Trusted studio in Khammam for authentic OEM spares and wiper blades for my {vehicle}'
  ]
};
const LOCAL_MIDDLES = {
  Balanced: [
    'and the finish exceeded expectations.',
    'with zero rush and crystal-clear pricing from start to finish.',
    'and everything was delivered right on the promised slot time.'
  ],
  Detailed: [
    '— rotary polish removed every swirl mark, edges were wrapped neatly, and gloss is mirror-like.',
    '— OEM couplers stayed untouched, alignment was double-checked, and warranty card was handed over.'
  ],
  'Short & Crisp': [
    '— super neat work and fast delivery.',
    '— genuine parts and honest rates.'
  ],
  Hospitality: [
    '— Vijay personally inspected the finish before handover, and lounge hospitality was wonderful.',
    '— courteous crew, live tracker updates, and complimentary coffee while waiting.'
  ]
};
const LOCAL_CLOSERS = [
  'Easily the best detailing and spare parts studio in Khammam.',
  'Highly recommend Pushpa Car Gallery on Bypass Road.',
  '5 stars for genuine quality and transparent billing!',
  'Will definitely come back for periodic care.'
];

export function generateReviewCommentsLocal({
  count = 5,
  category = 'All',
  vehicle = '',
  tone = 'Balanced',
  customerName = '',
  locality = '',
  rating = 5,
  existingTexts = []
} = {}) {
  const safeCount = Math.min(100, Math.max(1, Number(count) || 5));
  const cats = Object.keys(LOCAL_INTROS);
  const tones = Object.keys(LOCAL_MIDDLES);
  const seen = new Set((existingTexts || []).map((t) => String(t).trim().toLowerCase()));
  const out = [];

  for (let i = 0; i < safeCount; i++) {
    let pickedCat = category !== 'All' && LOCAL_INTROS[category] ? category : cats[Math.floor(Math.random() * cats.length)];
    let pickedTone = tone !== 'Mixed' && LOCAL_MIDDLES[tone] ? tone : tones[Math.floor(Math.random() * tones.length)];
    let pickedVehicle = vehicle.trim() || LOCAL_VEHICLES[Math.floor(Math.random() * LOCAL_VEHICLES.length)];
    let text = '';

    for (let attempt = 0; attempt < 10; attempt++) {
      const intros = LOCAL_INTROS[pickedCat];
      const mids = LOCAL_MIDDLES[pickedTone];
      const intro = intros[Math.floor(Math.random() * intros.length)].replace('{vehicle}', pickedVehicle);
      const mid = mids[Math.floor(Math.random() * mids.length)];
      const closer = LOCAL_CLOSERS[Math.floor(Math.random() * LOCAL_CLOSERS.length)];
      const candidate = `${intro} ${mid} ${closer}`.replace(/\s+/g, ' ').trim();
      text = candidate;
      if (!seen.has(candidate.toLowerCase())) {
        seen.add(candidate.toLowerCase());
        break;
      }
      pickedVehicle = LOCAL_VEHICLES[Math.floor(Math.random() * LOCAL_VEHICLES.length)];
      if (category === 'All') pickedCat = cats[Math.floor(Math.random() * cats.length)];
    }

    out.push({
      id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${i}`,
      author: customerName.trim() || LOCAL_NAMES[Math.floor(Math.random() * LOCAL_NAMES.length)],
      locality: locality.trim() || LOCAL_LOCALITIES[Math.floor(Math.random() * LOCAL_LOCALITIES.length)],
      vehicle: pickedVehicle,
      category: pickedCat,
      tone: pickedTone,
      rating: Math.min(5, Math.max(1, Number(rating) || 5)),
      text,
      published: false,
      source: 'generated',
      createdAt: Date.now() + i
    });
  }
  return out;
}

/** Copy text synchronously where possible so window.open keeps user gesture activation on mobile. */
export function copyTextSyncFriendly(text) {
  const cleanText = String(text || '').trim();
  if (!cleanText) return false;
  let copied = false;
  try {
    if (typeof document !== 'undefined' && document.body) {
      const ta = document.createElement('textarea');
      ta.value = cleanText;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-9999px';
      ta.style.left = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      if (ta.setSelectionRange) ta.setSelectionRange(0, cleanText.length);
      copied = Boolean(document.execCommand && document.execCommand('copy'));
      ta.remove();
    }
  } catch {
    copied = false;
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(cleanText).catch(() => {});
      copied = true;
    }
  } catch {
    // Best-effort clipboard copy
  }
  return copied;
}

const inMemoryUsedReviewIds = new Set();
let inMemoryLastReviewId = '';

/** Pick a random non-repeating review from the backend reviews bank, falling back to unlimited local generation. */
export function pickRandomBackendReview(reviewsMap, { category = 'All' } = {}) {
  const allValid = Object.values(reviewsMap || {}).filter((r) => r && String(r.text || '').trim().length > 0);
  const catMatches =
    category && category !== 'All'
      ? allValid.filter((r) => String(r.category || '').toLowerCase() === String(category).toLowerCase())
      : allValid;
  const pool = catMatches.length > 0 ? catMatches : allValid;

  const storageKey = 'pcg_used_random_reviews_v1';
  const storedUsed = safeStorage.get(storageKey, []);
  const usedSet = new Set([
    ...(Array.isArray(storedUsed) ? storedUsed : []),
    ...inMemoryUsedReviewIds
  ]);
  const lastId = safeStorage.get('pcg_last_random_review_id_v1', '') || inMemoryLastReviewId;

  if (pool.length > 0) {
    let unused = pool.filter((r, idx) => !usedSet.has(String(r.id || `idx_${idx}`)));
    if (unused.length === 0) {
      usedSet.clear();
      inMemoryUsedReviewIds.clear();
      unused = pool.length > 1 && lastId ? pool.filter((r) => String(r.id || '') !== lastId) : pool;
    }
    const picked = unused[Math.floor(Math.random() * unused.length)] || pool[0];
    const pickedKey = String(picked.id || picked.text.slice(0, 32));
    usedSet.add(pickedKey);
    inMemoryUsedReviewIds.add(pickedKey);
    inMemoryLastReviewId = pickedKey;
    safeStorage.set(storageKey, Array.from(usedSet).slice(-500));
    safeStorage.set('pcg_last_random_review_id_v1', pickedKey);
    return picked;
  }

  return generateReviewCommentsLocal({
    count: 1,
    category: category || 'All',
    tone: 'Mixed'
  })[0];
}

/** Copy text to clipboard without breaking synchronous click gesture and open the Google Review URL in a single tap. */
export function copyAndOpenGoogleReview(commentText, googleUrl = SHOP_INFO.googleReviewUrl) {
  const cleanText = String(commentText || '').trim();
  const targetUrl = sanitizeUrl(googleUrl, SHOP_INFO.googleReviewUrl);

  if (cleanText) {
    copyTextSyncFriendly(cleanText);
    showToast('Random review copied! Opening Google Reviews — just paste & post!', 'success');
  } else {
    showToast('Opening Google Review system...', 'info');
  }

  const opened = window.open(targetUrl, '_blank', 'noopener,noreferrer');
  if (!opened) {
    window.location.href = targetUrl;
  }
}

/** One-tap fastest Google Review flow: picks a random backend comment, copies it, and opens Google Reviews immediately. */
export function instantRandomGoogleReview(reviewsMap, googleUrl = SHOP_INFO.googleReviewUrl, options = {}) {
  const picked = pickRandomBackendReview(reviewsMap, options);
  copyAndOpenGoogleReview(picked?.text || '', googleUrl);
  return picked;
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
    warning: 'background:#B45309; color:#FFFFFF; border:1px solid rgba(255,255,255,0.2);',
    info: 'background:#0F172A; color:#F8FAFC; border:1px solid rgba(217,139,43,0.45);'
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
    card.className = 'w-full max-w-md rounded-2xl bg-white text-slate-900 border border-slate-200 shadow-2xl p-6';

    const titleEl = document.createElement('h3');
    titleEl.className = 'font-display text-2xl font-semibold tracking-tight text-slate-900';
    titleEl.textContent = title;

    const msgEl = document.createElement('p');
    msgEl.className = 'mt-2 text-sm text-slate-600 leading-relaxed';
    msgEl.textContent = message;

    card.appendChild(titleEl);
    card.appendChild(msgEl);

    let pinInput = null;
    let pinErr = null;
    if (requirePin) {
      const pinWrap = document.createElement('div');
      pinWrap.className = 'mt-4';
      const pinLabel = document.createElement('label');
      pinLabel.className = 'block text-xs font-semibold text-slate-600 mb-1.5';
      pinLabel.textContent = 'Enter Admin PIN to Authorize';
      pinInput = document.createElement('input');
      pinInput.type = 'password';
      pinInput.inputMode = 'numeric';
      pinInput.maxLength = 12;
      pinInput.placeholder = 'Enter Admin PIN';
      pinInput.className = 'w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-amber-600';
      pinErr = document.createElement('p');
      pinErr.className = 'mt-1.5 text-xs text-red-700 hidden';
      pinWrap.appendChild(pinLabel);
      pinWrap.appendChild(pinInput);
      pinWrap.appendChild(pinErr);
      card.appendChild(pinWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'mt-6 flex items-center justify-end gap-3';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-100 transition-colors';
    cancelBtn.textContent = cancelLabel;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = destructive
      ? 'px-4 py-2 rounded-xl bg-red-700 text-white text-sm font-semibold hover:bg-red-800 transition-colors'
      : 'px-4 py-2 rounded-xl bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 transition-colors';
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
      pinInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          confirmBtn.click();
        }
      });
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
