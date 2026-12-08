// Pushpa Car Gallery - Customer Storefront, Real-Time Slot Booker & Spare Parts Cart
import { subscribeNode, syncPushWithId } from './firebase-config.js';
import { DEFAULT_SERVICES, DEFAULT_INVENTORY } from './seed-data.js';
import {
  SHOP_INFO,
  PART_CATEGORIES,
  TIME_SLOTS,
  WASH_STAGES,
  esc,
  sanitizeUrl,
  safeStorage,
  safeNum,
  formatINR,
  buildWhatsAppUrl,
  buildUpiUri,
  renderQrCode,
  getTodayDateKey,
  getNextDays,
  isShopOpenNow,
  formatDateTime,
  generateCode,
  showToast
} from './utils.js';

const state = {
  services: { ...DEFAULT_SERVICES },
  inventory: { ...DEFAULT_INVENTORY },
  bookings: {},
  slotLocks: {},
  orders: {},
  settings: {
    defaultBayCapacity: SHOP_INFO.defaultBayCapacity,
    upiId: SHOP_INFO.upiId,
    phone: SHOP_INFO.phone
  },
  vehicleType: 'SUV',
  serviceCategory: 'All',
  selectedServiceIds: ['srv_foam_wash'],
  selectedDate: getTodayDateKey(),
  selectedSlot: '',
  partCategory: 'All',
  partSearch: '',
  cart: safeStorage.get('pcg_customer_cart_v1', []),
  cartPayMethod: 'Pay at Shop'
};

const els = {
  header: document.getElementById('site-header'),
  scrollProgress: document.getElementById('scroll-progress'),
  heroVideoWrap: document.getElementById('hero-video-wrap'),
  liveShopStatus: document.getElementById('live-shop-status'),
  heroBayPill: document.getElementById('hero-bay-pill'),
  serviceCategoryPills: document.getElementById('service-category-pills'),
  servicesGrid: document.getElementById('services-grid'),
  bookingDateStrip: document.getElementById('booking-date-strip'),
  selectedDateReadout: document.getElementById('selected-date-readout'),
  bookingSlotsGrid: document.getElementById('booking-slots-grid'),
  bookingVehicleLabel: document.getElementById('booking-vehicle-label'),
  selectedServicesSummary: document.getElementById('selected-services-summary'),
  bookingTotalEstimate: document.getElementById('booking-total-estimate'),
  bookingForm: document.getElementById('booking-form'),
  bookingConfirmCard: document.getElementById('booking-confirmation-card'),
  partsCategoryPills: document.getElementById('parts-category-pills'),
  partsSearchInput: document.getElementById('parts-search-input'),
  partsGrid: document.getElementById('parts-grid'),
  trackerForm: document.getElementById('tracker-form'),
  trackerQuery: document.getElementById('tracker-query'),
  trackerResults: document.getElementById('tracker-results'),
  cartDrawer: document.getElementById('cart-drawer'),
  cartItemsList: document.getElementById('cart-items-list'),
  cartTotalAmount: document.getElementById('cart-total-amount'),
  cartCountBadge: document.getElementById('cart-count-badge'),
  mobileCartBadge: document.getElementById('mobile-cart-badge'),
  cartUpiBox: document.getElementById('cart-upi-box'),
  cartUpiQr: document.getElementById('cart-upi-qr'),
  cartUpiAmountLabel: document.getElementById('cart-upi-amount-label')
};

function initScrollChoreography() {
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealTargets = document.querySelectorAll('.reveal-block');

  if (prefersReduced || !('IntersectionObserver' in window)) {
    revealTargets.forEach((el) => el.classList.add('is-visible'));
  } else {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    revealTargets.forEach((el) => observer.observe(el));
  }

  let ticking = false;
  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const scrollY = window.scrollY || window.pageYOffset || 0;
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const pct = Math.min(100, Math.max(0, (scrollY / maxScroll) * 100));
        if (els.scrollProgress) els.scrollProgress.style.width = `${pct.toFixed(1)}%`;

        if (els.header) {
          if (scrollY > 40) els.header.classList.add('obsidian-header-scrolled');
          else els.header.classList.remove('obsidian-header-scrolled');
        }

        if (!prefersReduced && els.heroVideoWrap && scrollY < window.innerHeight * 1.2) {
          const scale = 1 + Math.min(0.12, scrollY * 0.00014);
          const translateY = Math.min(48, scrollY * 0.12);
          els.heroVideoWrap.style.transform = `translate3d(0, ${translateY}px, 0) scale(${scale})`;
        }
        ticking = false;
      });
    },
    { passive: true }
  );
}

function attachTiltEffect(container) {
  if (!container || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  container.querySelectorAll('.tilt-card').forEach((card) => {
    card.addEventListener('mousemove', (e) => {
      const rect = card.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width - 0.5;
      const y = (e.clientY - rect.top) / rect.height - 0.5;
      card.style.transform = `perspective(900px) rotateX(${(-y * 5).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg) translateY(-2px)`;
    });
    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  });
}

function updateLiveStatusBadge() {
  const open = isShopOpenNow();
  const activeToday = Object.values(state.bookings || {}).filter(
    (b) => b && b.date === getTodayDateKey() && (b.status === 'In Bay' || b.status === 'Polishing & QC')
  ).length;
  const capacity = Math.max(1, safeNum(state.settings?.defaultBayCapacity, SHOP_INFO.defaultBayCapacity));

  if (els.liveShopStatus) {
    els.liveShopStatus.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = `h-2 w-2 rounded-full ${open ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`;
    const txt = document.createElement('span');
    txt.textContent = open
      ? `Open Now (${activeToday}/${capacity} Bays Active)`
      : 'Closed Now (Booking Open 24/7)';
    els.liveShopStatus.appendChild(dot);
    els.liveShopStatus.appendChild(txt);
  }

  if (els.heroBayPill) {
    els.heroBayPill.textContent = open
      ? `Bypass Road, Khammam : Open Till 10:00 PM (${activeToday}/${capacity} Bays Active)`
      : 'Bypass Road, Khammam : Online Bay Booking Active 24/7';
  }
}

function renderVehicleTabs() {
  document.querySelectorAll('.vehicle-tab').forEach((btn) => {
    const active = btn.dataset.vehicle === state.vehicleType;
    btn.className = active
      ? 'vehicle-tab px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all bg-[#D98B2B] text-[#0A0A0C] shadow'
      : 'vehicle-tab px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all text-[#9CA3AF] hover:text-white';
  });
  if (els.bookingVehicleLabel) els.bookingVehicleLabel.textContent = state.vehicleType;
}

function renderServices() {
  const allServices = Object.values(state.services || {}).filter((s) => s && s.active !== false);
  const categories = ['All', ...new Set(allServices.map((s) => s.category || 'Detailing'))];

  if (els.serviceCategoryPills) {
    els.serviceCategoryPills.innerHTML = categories
      .map((cat) => {
        const active = cat === state.serviceCategory;
        return `<button type="button" data-srv-cat="${esc(cat)}" class="px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
          active
            ? 'bg-[#D98B2B] text-[#0A0A0C] border-[#D98B2B]'
            : 'bg-[#0A0A0C] text-[#E5E7EB]/80 border-white/15 hover:border-[#D98B2B]/50'
        }">${esc(cat)}</button>`;
      })
      .join('');
  }

  const filtered = allServices.filter(
    (s) => state.serviceCategory === 'All' || s.category === state.serviceCategory
  );

  if (els.servicesGrid) {
    if (filtered.length === 0) {
      els.servicesGrid.innerHTML =
        '<div class="col-span-full p-8 rounded-3xl bg-[#0A0A0C] border border-white/10 text-center text-sm text-[#9CA3AF]">No wash or detailing packages available in this category yet.</div>';
    } else {
      els.servicesGrid.innerHTML = filtered
        .map((srv) => {
          const price = safeNum(srv.prices?.[state.vehicleType], safeNum(srv.prices?.SUV, 0));
          const selected = state.selectedServiceIds.includes(srv.id);
          const inclusions = Array.isArray(srv.inclusions) ? srv.inclusions : [];
          const imgSrc = sanitizeUrl(srv.image, 'assets/service-ceramic.jpg');

          return `
            <article class="tilt-card shimmer-ring rounded-3xl overflow-hidden bg-[#0A0A0C] flex flex-col">
              <div class="relative h-48 overflow-hidden bg-[#18181E]">
                <img src="${esc(imgSrc)}" alt="${esc(srv.name)}" class="w-full h-full object-cover" loading="lazy" onerror="this.src='pushpacarlogo.jpg'" />
                <div class="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-transparent to-transparent"></div>
                <span class="absolute bottom-3 left-4 text-xs font-semibold text-[#F0B254]">${esc(srv.category)}</span>
                <span class="absolute bottom-3 right-4 text-xs text-[#E5E7EB]/85 tabular-nums">${esc(srv.durationMins || 60)} mins</span>
              </div>
              <div class="p-6 flex-1 flex flex-col">
                <h3 class="font-display text-2xl font-semibold text-white leading-snug">${esc(srv.name)}</h3>
                <p class="mt-2 text-sm text-[#9CA3AF] leading-relaxed">${esc(srv.description)}</p>
                ${
                  inclusions.length
                    ? `<ul class="mt-4 space-y-1.5 text-xs text-[#E5E7EB]/80">${inclusions
                        .slice(0, 4)
                        .map(
                          (inc) =>
                            `<li class="flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-[#D98B2B]"></span><span>${esc(inc)}</span></li>`
                        )
                        .join('')}</ul>`
                    : ''
                }
                <div class="mt-auto pt-5 flex items-center justify-between gap-3 border-t border-white/10 mt-5">
                  <div>
                    <span class="block text-[11px] text-[#9CA3AF]">${esc(state.vehicleType)} Rate</span>
                    <span class="font-display text-3xl font-semibold text-[#F0B254] tabular-nums">${esc(formatINR(price))}</span>
                  </div>
                  <button type="button" data-select-srv="${esc(srv.id)}" class="px-4 py-2.5 rounded-xl text-xs font-bold transition-all ${
                    selected
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/10 text-white hover:bg-[#D98B2B] hover:text-[#0A0A0C]'
                  }">
                    ${selected ? 'Selected for Slot' : 'Select for Slot'}
                  </button>
                </div>
              </div>
            </article>
          `;
        })
        .join('');
      attachTiltEffect(els.servicesGrid);
    }
  }

  renderSelectedServicesSummary();
}

function renderSelectedServicesSummary() {
  const chosen = state.selectedServiceIds
    .map((id) => state.services[id])
    .filter(Boolean);

  let total = 0;
  if (els.selectedServicesSummary) {
    if (chosen.length === 0) {
      els.selectedServicesSummary.innerHTML =
        '<p class="text-xs text-amber-400">Select at least one wash or detailing package above.</p>';
    } else {
      els.selectedServicesSummary.innerHTML = chosen
        .map((srv) => {
          const price = safeNum(srv.prices?.[state.vehicleType], 0);
          total += price;
          return `
            <div class="flex items-center justify-between gap-3 py-1.5">
              <span class="text-white font-medium">${esc(srv.name)}</span>
              <div class="flex items-center gap-3">
                <span class="text-[#F0B254] font-semibold tabular-nums">${esc(formatINR(price))}</span>
                <button type="button" data-remove-srv="${esc(srv.id)}" class="text-xs text-[#9CA3AF] hover:text-red-400" aria-label="Remove package">Remove</button>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }
  if (els.bookingTotalEstimate) {
    els.bookingTotalEstimate.textContent = formatINR(total);
  }
}

function getSlotStatus(dateKey, slotObj, dayOfWeek) {
  const capacity = Math.max(1, safeNum(state.settings?.defaultBayCapacity, SHOP_INFO.defaultBayCapacity));
  const locked = Boolean(state.slotLocks?.[dateKey]?.[slotObj.key]?.blocked);
  const satClosedEarly = dayOfWeek === 6 && slotObj.hour < 10;

  const now = new Date();
  const isToday = dateKey === getTodayDateKey(now);
  const pastToday = isToday && slotObj.hour <= now.getHours();

  const bookedCount = Object.values(state.bookings || {}).filter(
    (b) => b && b.date === dateKey && b.timeSlot === slotObj.key
  ).length;

  const remaining = Math.max(0, capacity - bookedCount);

  if (satClosedEarly) return { available: false, label: 'Opens 10 AM', tone: 'muted' };
  if (pastToday) return { available: false, label: 'Passed', tone: 'muted' };
  if (locked) return { available: false, label: 'Blocked', tone: 'danger' };
  if (remaining === 0) return { available: false, label: 'Booked', tone: 'danger' };
  if (remaining === 1) return { available: true, label: '1 Bay Left', tone: 'amber' };
  return { available: true, label: 'Available', tone: 'emerald' };
}

function renderBookingCalendar() {
  const days = getNextDays(15);
  const activeDay = days.find((d) => d.key === state.selectedDate) || days[0];
  state.selectedDate = activeDay.key;

  if (els.selectedDateReadout) {
    els.selectedDateReadout.textContent = `${activeDay.dayLabel}, ${activeDay.dateNum} ${activeDay.monthLabel}`;
  }

  if (els.bookingDateStrip) {
    els.bookingDateStrip.innerHTML = days
      .map((d) => {
        const active = d.key === state.selectedDate;
        return `
          <button type="button" data-date-key="${esc(d.key)}" class="shrink-0 min-w-[78px] px-3 py-2.5 rounded-2xl border text-center transition-all ${
            active
              ? 'bg-[#D98B2B] border-[#D98B2B] text-[#0A0A0C]'
              : 'bg-[#0A0A0C] border-white/10 text-[#E5E7EB] hover:border-[#D98B2B]/50'
          }">
            <span class="block text-[10px] font-semibold uppercase tracking-wider opacity-80">${esc(d.dayLabel)}</span>
            <span class="block font-display text-2xl font-bold tabular-nums leading-tight mt-0.5">${esc(d.dateNum)}</span>
            <span class="block text-[10px] opacity-80">${esc(d.monthLabel)}</span>
          </button>
        `;
      })
      .join('');
  }

  if (els.bookingSlotsGrid) {
    els.bookingSlotsGrid.innerHTML = TIME_SLOTS.map((slot) => {
      const info = getSlotStatus(state.selectedDate, slot, activeDay.dayOfWeek);
      const isSelected = state.selectedSlot === slot.key && info.available;
      const badgeCls =
        info.tone === 'emerald'
          ? 'text-emerald-400'
          : info.tone === 'amber'
            ? 'text-amber-400'
            : info.tone === 'danger'
              ? 'text-red-400'
              : 'text-[#9CA3AF]/60';

      return `
        <button type="button" ${info.available ? '' : 'disabled'} data-slot-key="${esc(slot.key)}" class="p-3 rounded-2xl border text-left transition-all ${
          !info.available
            ? 'bg-[#0A0A0C]/50 border-white/5 opacity-55 cursor-not-allowed'
            : isSelected
              ? 'bg-[#D98B2B] border-[#D98B2B] text-[#0A0A0C] shadow-lg'
              : 'bg-[#0A0A0C] border-white/15 text-white hover:border-[#D98B2B]/60'
        }">
          <span class="block text-sm font-bold tabular-nums">${esc(slot.label)}</span>
          <span class="block text-[11px] font-semibold mt-0.5 ${isSelected ? 'text-[#0A0A0C]' : badgeCls}">${esc(info.label)}</span>
        </button>
      `;
    }).join('');
  }
}

function renderPartsCatalog() {
  if (els.partsCategoryPills) {
    els.partsCategoryPills.innerHTML = PART_CATEGORIES.map((cat) => {
      const active = cat === state.partCategory;
      return `<button type="button" data-part-cat="${esc(cat)}" class="px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
        active
          ? 'bg-[#D98B2B] text-[#0A0A0C] border-[#D98B2B]'
          : 'bg-[#0A0A0C] text-[#E5E7EB]/80 border-white/15 hover:border-[#D98B2B]/50'
      }">${esc(cat)}</button>`;
    }).join('');
  }

  const query = state.partSearch.trim().toLowerCase();
  const items = Object.values(state.inventory || {}).filter((item) => {
    if (!item || item.active === false) return false;
    if (state.partCategory !== 'All' && item.category !== state.partCategory) return false;
    if (!query) return true;
    return (
      String(item.name || '').toLowerCase().includes(query) ||
      String(item.sku || '').toLowerCase().includes(query) ||
      String(item.brandCompatibility || '').toLowerCase().includes(query) ||
      String(item.category || '').toLowerCase().includes(query)
    );
  });

  if (!els.partsGrid) return;
  if (items.length === 0) {
    els.partsGrid.innerHTML =
      '<div class="col-span-full p-8 rounded-3xl bg-[#0A0A0C] border border-white/10 text-center text-sm text-[#9CA3AF]">No genuine parts matched your filter. Call +91 98480 88319 for instant stock inquiry.</div>';
    return;
  }

  els.partsGrid.innerHTML = items
    .map((item) => {
      const qty = Math.max(0, safeNum(item.stockQty, 0));
      const low = Math.max(1, safeNum(item.lowStockThreshold, 3));
      const outOfStock = qty <= 0;
      const stockLabel = outOfStock ? 'Out of Stock' : qty <= low ? `Only ${qty} Left` : 'In Stock';
      const stockCls = outOfStock ? 'text-red-400' : qty <= low ? 'text-amber-400' : 'text-emerald-400';
      const imgSrc = sanitizeUrl(item.image, 'assets/part-spares.jpg');
      const mrp = safeNum(item.mrp, 0);
      const sell = safeNum(item.sellingPrice, 0);

      return `
        <article class="tilt-card shimmer-ring rounded-3xl overflow-hidden bg-[#0A0A0C] flex flex-col">
          <div class="relative h-44 bg-[#18181E] overflow-hidden">
            <img src="${esc(imgSrc)}" alt="${esc(item.name)}" class="w-full h-full object-cover" loading="lazy" onerror="this.src='pushpacarlogo.jpg'" />
            <div class="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-transparent to-transparent"></div>
            <span class="absolute bottom-2.5 left-3.5 text-[11px] font-semibold ${stockCls}">${esc(stockLabel)}</span>
            <span class="absolute bottom-2.5 right-3.5 text-[10px] text-[#9CA3AF] tabular-nums">${esc(item.sku)}</span>
          </div>
          <div class="p-5 flex-1 flex flex-col">
            <span class="text-[11px] font-semibold text-[#F0B254]">${esc(item.category)}</span>
            <h3 class="mt-1 font-display text-xl font-semibold text-white leading-snug">${esc(item.name)}</h3>
            <p class="mt-1.5 text-xs text-[#9CA3AF] line-clamp-2">${esc(item.brandCompatibility || '')}</p>
            ${item.warrantyText ? `<p class="mt-2 text-[11px] text-emerald-400/90">${esc(item.warrantyText)}</p>` : ''}
            <div class="mt-auto pt-4 border-t border-white/10 mt-4 flex items-center justify-between gap-2">
              <div>
                <span class="font-display text-2xl font-semibold text-[#F0B254] tabular-nums">${esc(formatINR(sell))}</span>
                ${mrp > sell ? `<span class="ml-1.5 text-xs text-[#9CA3AF] line-through tabular-nums">${esc(formatINR(mrp))}</span>` : ''}
              </div>
              <button type="button" ${outOfStock ? 'disabled' : ''} data-add-cart="${esc(item.id)}" class="px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                outOfStock
                  ? 'bg-white/5 text-[#9CA3AF] cursor-not-allowed'
                  : 'bg-[#D98B2B] text-[#0A0A0C] hover:brightness-110'
              }">
                ${outOfStock ? 'Sold Out' : 'Add to Bag'}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  attachTiltEffect(els.partsGrid);
}

function renderCart() {
  const validCart = state.cart
    .map((entry) => {
      const inv = state.inventory[entry.id];
      if (!inv) return null;
      const maxQty = Math.max(0, safeNum(inv.stockQty, 0));
      const qty = Math.min(Math.max(1, safeNum(entry.qty, 1)), Math.max(1, maxQty));
      return { ...entry, item: inv, qty };
    })
    .filter(Boolean);

  state.cart = validCart.map((c) => ({ id: c.id, qty: c.qty }));
  safeStorage.set('pcg_customer_cart_v1', state.cart);

  const count = validCart.reduce((acc, c) => acc + c.qty, 0);
  if (els.cartCountBadge) els.cartCountBadge.textContent = String(count);
  if (els.mobileCartBadge) els.mobileCartBadge.textContent = String(count);

  let total = 0;
  if (els.cartItemsList) {
    if (validCart.length === 0) {
      els.cartItemsList.innerHTML =
        '<div class="p-8 text-center text-sm text-[#9CA3AF]">Your parts bag is empty. Browse genuine spares and accessories to add items.</div>';
    } else {
      els.cartItemsList.innerHTML = validCart
        .map(({ item, qty }) => {
          const lineTotal = safeNum(item.sellingPrice, 0) * qty;
          total += lineTotal;
          return `
            <div class="p-3.5 rounded-2xl bg-[#0A0A0C] border border-white/10 flex items-center gap-3">
              <img src="${esc(sanitizeUrl(item.image, 'assets/part-spares.jpg'))}" alt="${esc(item.name)}" class="w-14 h-14 rounded-xl object-cover shrink-0" />
              <div class="flex-1 min-w-0">
                <p class="text-sm font-semibold text-white truncate">${esc(item.name)}</p>
                <p class="text-xs text-[#F0B254] tabular-nums mt-0.5">${esc(formatINR(item.sellingPrice))} x ${qty} = ${esc(formatINR(lineTotal))}</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" data-cart-dec="${esc(item.id)}" class="w-7 h-7 rounded-lg bg-white/10 text-white text-xs font-bold hover:bg-white/20">-</button>
                <span class="w-6 text-center text-xs font-semibold tabular-nums text-white">${qty}</span>
                <button type="button" data-cart-inc="${esc(item.id)}" class="w-7 h-7 rounded-lg bg-white/10 text-white text-xs font-bold hover:bg-white/20">+</button>
              </div>
            </div>
          `;
        })
        .join('');
    }
  }

  if (els.cartTotalAmount) els.cartTotalAmount.textContent = formatINR(total);
  if (state.cartPayMethod === 'UPI QR' && els.cartUpiBox) {
    els.cartUpiBox.classList.remove('hidden');
    if (els.cartUpiAmountLabel) els.cartUpiAmountLabel.textContent = `Exact Amount: ${formatINR(total)}`;
    renderQrCode(
      els.cartUpiQr,
      buildUpiUri({ vpa: state.settings.upiId || SHOP_INFO.upiId, amount: total, note: 'Pushpa Car Gallery Parts' }),
      104
    );
  } else if (els.cartUpiBox) {
    els.cartUpiBox.classList.add('hidden');
  }
}

function renderTrackerResults(queryText) {
  if (!els.trackerResults) return;
  const q = String(queryText || '').trim().toLowerCase();
  if (!q) {
    els.trackerResults.innerHTML = '';
    return;
  }
  const qDigits = q.replace(/\D/g, '');

  const matchingBookings = Object.values(state.bookings || {}).filter((b) => {
    if (!b) return false;
    const codeMatch = String(b.bookingCode || '').toLowerCase().includes(q);
    const phoneDigits = String(b.phone || '').replace(/\D/g, '');
    const phoneMatch = qDigits.length >= 4 && phoneDigits.includes(qDigits);
    const regMatch = String(b.vehicleNumber || '').toLowerCase().includes(q);
    return codeMatch || phoneMatch || regMatch;
  });

  const matchingOrders = Object.values(state.orders || {}).filter((o) => {
    if (!o) return false;
    const codeMatch = String(o.orderCode || '').toLowerCase().includes(q);
    const phoneDigits = String(o.phone || '').replace(/\D/g, '');
    const phoneMatch = qDigits.length >= 4 && phoneDigits.includes(qDigits);
    return codeMatch || phoneMatch;
  });

  if (matchingBookings.length === 0 && matchingOrders.length === 0) {
    els.trackerResults.innerHTML =
      '<div class="p-6 rounded-3xl bg-[#121216] border border-white/10 text-center text-sm text-[#9CA3AF]">No active booking or spare parts order found for that code or phone number.</div>';
    return;
  }

  const bookingCards = matchingBookings
    .map((b) => {
      const stageIndex = Math.max(0, WASH_STAGES.indexOf(b.status));
      const stageLabels = ['1. Slot Confirmed', '2. Foam Wash & Bay', '3. Polishing & QC', '4. Ready for Pickup'];
      return `
        <div class="p-6 rounded-3xl bg-[#121216] border border-[#D98B2B]/35 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span class="text-xs font-semibold text-[#F0B254]">${esc(b.bookingCode)}</span>
              <h3 class="font-display text-2xl font-semibold text-white">${esc(b.customerName)} - ${esc(b.vehicleNumber)}</h3>
              <p class="text-xs text-[#9CA3AF]">${esc(b.date)} at ${esc(b.timeSlot)} | ${esc((b.serviceNames || []).join(', '))}</p>
            </div>
            <span class="px-3.5 py-1.5 rounded-full bg-[#D98B2B]/20 text-[#F0B254] text-xs font-bold">${esc(b.status)}</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
            ${stageLabels
              .map((label, idx) => {
                const done = idx <= stageIndex;
                return `
                  <div class="p-3 rounded-2xl border ${
                    done ? 'bg-[#D98B2B]/15 border-[#D98B2B] text-white' : 'bg-[#0A0A0C] border-white/10 text-[#9CA3AF]'
                  }">
                    <span class="block text-xs font-semibold">${esc(label)}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `;
    })
    .join('');

  const orderCards = matchingOrders
    .map((o) => {
      return `
        <div class="p-6 rounded-3xl bg-[#121216] border border-white/15 flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="text-xs font-semibold text-[#F0B254]">Parts Order ${esc(o.orderCode)}</span>
            <h3 class="font-display text-2xl font-semibold text-white">${esc(o.customerName)}</h3>
            <p class="text-xs text-[#9CA3AF]">${esc((o.items || []).map((i) => `${i.name} x${i.qty}`).join(', '))}</p>
            <p class="text-xs text-[#9CA3AF] mt-1">${esc(formatDateTime(o.createdAt))}</p>
          </div>
          <div class="text-right">
            <span class="px-3.5 py-1.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-bold">${esc(o.status)}</span>
            <p class="mt-2 font-display text-2xl font-semibold text-[#F0B254] tabular-nums">${esc(formatINR(o.grandTotal))}</p>
          </div>
        </div>
      `;
    })
    .join('');

  els.trackerResults.innerHTML = bookingCards + orderCards;
}

function captureGpsToInput(inputEl) {
  if (!navigator.geolocation) {
    showToast('GPS location is unavailable on this browser. Please enter your landmark.', 'warning');
    return;
  }
  showToast('Detecting your GPS pin...', 'info');
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      inputEl.value = `https://maps.google.com/?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
      showToast('GPS location pinned successfully.', 'success');
    },
    () => {
      showToast('Could not read GPS permission. You can type your Khammam landmark.', 'warning');
    },
    { enableHighAccuracy: true, timeout: 8000 }
  );
}

function bindEvents() {
  document.querySelectorAll('.vehicle-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.vehicleType = btn.dataset.vehicle || 'SUV';
      renderVehicleTabs();
      renderServices();
    });
  });

  els.serviceCategoryPills?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-srv-cat]');
    if (!btn) return;
    state.serviceCategory = btn.dataset.srvCat;
    renderServices();
  });

  els.servicesGrid?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-select-srv]');
    if (!btn) return;
    const id = btn.dataset.selectSrv;
    if (state.selectedServiceIds.includes(id)) {
      state.selectedServiceIds = state.selectedServiceIds.filter((s) => s !== id);
    } else {
      state.selectedServiceIds = [...state.selectedServiceIds, id];
    }
    renderServices();
  });

  els.selectedServicesSummary?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-srv]');
    if (!btn) return;
    const id = btn.dataset.removeSrv;
    state.selectedServiceIds = state.selectedServiceIds.filter((s) => s !== id);
    renderServices();
  });

  els.bookingDateStrip?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-date-key]');
    if (!btn) return;
    state.selectedDate = btn.dataset.dateKey;
    state.selectedSlot = '';
    renderBookingCalendar();
  });

  els.bookingSlotsGrid?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-slot-key]');
    if (!btn || btn.disabled) return;
    state.selectedSlot = btn.dataset.slotKey;
    renderBookingCalendar();
  });

  document.getElementById('bk-gps-btn')?.addEventListener('click', () => {
    captureGpsToInput(document.getElementById('bk-gps'));
  });

  els.bookingForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!state.selectedSlot) {
      showToast('Please select an available hourly bay slot first.', 'warning');
      return;
    }
    const chosen = state.selectedServiceIds.map((id) => state.services[id]).filter(Boolean);
    if (chosen.length === 0) {
      showToast('Please select at least one wash or detailing service.', 'warning');
      return;
    }

    const activeDay = getNextDays(15).find((d) => d.key === state.selectedDate);
    const slotObj = TIME_SLOTS.find((s) => s.key === state.selectedSlot);
    if (activeDay && slotObj && !getSlotStatus(state.selectedDate, slotObj, activeDay.dayOfWeek).available) {
      showToast('That bay slot was just filled. Please pick another time.', 'error');
      renderBookingCalendar();
      return;
    }

    const customerName = document.getElementById('bk-name').value.trim();
    const phone = document.getElementById('bk-phone').value.trim();
    const vehicleNumber = document.getElementById('bk-reg').value.trim().toUpperCase();
    const vehicleModel = document.getElementById('bk-model').value.trim();
    const gpsLocation = document.getElementById('bk-gps').value.trim();

    const totalEstimate = chosen.reduce((sum, srv) => sum + safeNum(srv.prices?.[state.vehicleType], 0), 0);
    const bookingCode = generateCode('PCG');
    const bookingData = {
      bookingCode,
      customerName,
      phone,
      vehicleNumber,
      vehicleModel,
      vehicleType: state.vehicleType,
      serviceIds: chosen.map((s) => s.id),
      serviceNames: chosen.map((s) => s.name),
      date: state.selectedDate,
      timeSlot: state.selectedSlot,
      gpsLocation,
      totalEstimate,
      status: 'Booked',
      createdAt: Date.now()
    };

    const { payload } = syncPushWithId('bookings', bookingData);
    state.bookings[payload.id] = payload;
    renderBookingCalendar();

    const waMsg = [
      `Hello Pushpa Car Gallery! New Bay Slot Booking:`,
      `Booking ID: ${bookingCode}`,
      `Customer: ${customerName} (${phone})`,
      `Vehicle: ${vehicleModel || state.vehicleType} (${vehicleNumber})`,
      `Date & Time: ${state.selectedDate} at ${slotObj ? slotObj.label : state.selectedSlot}`,
      `Packages: ${bookingData.serviceNames.join(', ')}`,
      `Estimate: ${formatINR(totalEstimate)}`,
      gpsLocation ? `Location Pin: ${gpsLocation}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    const waHref = buildWhatsAppUrl(state.settings.phone || SHOP_INFO.phoneDigits, waMsg);

    if (els.bookingConfirmCard) {
      els.bookingConfirmCard.classList.remove('hidden');
      els.bookingConfirmCard.innerHTML = `
        <div class="flex items-center gap-3">
          <img src="pushpacarlogo.jpg" alt="Pushpa Car Gallery" class="w-10 h-10 rounded-xl object-cover border border-white/15" />
          <div>
            <p class="text-xs font-bold uppercase tracking-wider text-emerald-400">Bay Slot Confirmed</p>
            <h4 class="font-display text-2xl font-semibold text-white">Booking ID: ${esc(bookingCode)}</h4>
          </div>
        </div>
        <p class="text-sm text-[#E5E7EB]">
          Reserved for <strong class="text-white">${esc(vehicleNumber)}</strong> on <strong class="text-[#F0B254]">${esc(state.selectedDate)}</strong> at <strong class="text-[#F0B254]">${esc(slotObj ? slotObj.label : state.selectedSlot)}</strong>.
        </p>
        <div class="flex flex-wrap gap-3">
          <a href="${esc(waHref)}" target="_blank" rel="noopener" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F7648] text-white text-xs font-bold hover:bg-[#0B5D38]">
            Send Confirmation on WhatsApp
          </a>
          <button type="button" id="track-new-booking-btn" data-track-code="${esc(bookingCode)}" class="px-4 py-2.5 rounded-xl border border-white/15 text-xs font-semibold text-white hover:border-[#D98B2B]">
            View in Live Tracker
          </button>
        </div>
      `;
    }

    els.bookingForm.reset();
    state.selectedSlot = '';
    showToast(`Slot confirmed: ${bookingCode}`, 'success');
  });

  els.bookingConfirmCard?.addEventListener('click', (e) => {
    const btn = e.target.closest('#track-new-booking-btn');
    if (!btn) return;
    const code = btn.dataset.trackCode;
    if (els.trackerQuery) els.trackerQuery.value = code;
    renderTrackerResults(code);
    document.getElementById('tracker')?.scrollIntoView({ behavior: 'smooth' });
  });

  els.partsCategoryPills?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-part-cat]');
    if (!btn) return;
    state.partCategory = btn.dataset.partCat;
    renderPartsCatalog();
  });

  els.partsSearchInput?.addEventListener('input', (e) => {
    state.partSearch = e.target.value || '';
    renderPartsCatalog();
  });

  els.partsGrid?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-add-cart]');
    if (!btn) return;
    const id = btn.dataset.addCart;
    const item = state.inventory[id];
    if (!item || safeNum(item.stockQty, 0) <= 0) return;

    const existing = state.cart.find((c) => c.id === id);
    if (existing) {
      if (existing.qty >= safeNum(item.stockQty, 0)) {
        showToast(`Only ${item.stockQty} units currently in stock.`, 'warning');
        return;
      }
      existing.qty += 1;
    } else {
      state.cart.push({ id, qty: 1 });
    }
    renderCart();
    showToast(`Added ${item.name} to bag.`, 'success');
  });

  const openCart = () => els.cartDrawer?.classList.remove('hidden');
  const closeCart = () => els.cartDrawer?.classList.add('hidden');

  document.getElementById('open-cart-btn')?.addEventListener('click', openCart);
  document.getElementById('mobile-cart-btn')?.addEventListener('click', openCart);
  document.getElementById('close-cart-btn')?.addEventListener('click', closeCart);
  document.getElementById('cart-backdrop')?.addEventListener('click', closeCart);

  els.cartItemsList?.addEventListener('click', (e) => {
    const dec = e.target.closest('[data-cart-dec]');
    const inc = e.target.closest('[data-cart-inc]');
    if (dec) {
      const id = dec.dataset.cartDec;
      const entry = state.cart.find((c) => c.id === id);
      if (entry) {
        entry.qty -= 1;
        if (entry.qty <= 0) state.cart = state.cart.filter((c) => c.id !== id);
        renderCart();
      }
    } else if (inc) {
      const id = inc.dataset.cartInc;
      const item = state.inventory[id];
      const entry = state.cart.find((c) => c.id === id);
      if (entry && item) {
        if (entry.qty >= safeNum(item.stockQty, 0)) {
          showToast(`Maximum stock (${item.stockQty}) reached.`, 'warning');
          return;
        }
        entry.qty += 1;
        renderCart();
      }
    }
  });

  document.getElementById('cart-gps-btn')?.addEventListener('click', () => {
    captureGpsToInput(document.getElementById('cart-cust-gps'));
  });

  document.querySelectorAll('.cart-pay-opt').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.cartPayMethod = btn.dataset.pay || 'Pay at Shop';
      document.querySelectorAll('.cart-pay-opt').forEach((b) => {
        const active = b === btn;
        b.className = active
          ? 'cart-pay-opt py-2 px-3 rounded-xl border text-xs font-semibold transition-colors border-[#D98B2B] bg-[#D98B2B]/15 text-[#F0B254]'
          : 'cart-pay-opt py-2 px-3 rounded-xl border text-xs font-semibold transition-colors border-white/15 text-[#E5E7EB]';
      });
      renderCart();
    });
  });

  document.getElementById('cart-checkout-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.cart.length === 0) {
      showToast('Add spare parts to your bag before placing an order.', 'warning');
      return;
    }

    const customerName = document.getElementById('cart-cust-name').value.trim();
    const phone = document.getElementById('cart-cust-phone').value.trim();
    const gpsLocation = document.getElementById('cart-cust-gps').value.trim();
    const installAtShop = document.getElementById('cart-install-toggle').checked;

    const items = state.cart
      .map((entry) => {
        const inv = state.inventory[entry.id];
        if (!inv) return null;
        return {
          id: inv.id,
          sku: inv.sku,
          name: inv.name,
          qty: entry.qty,
          unitPrice: safeNum(inv.sellingPrice, 0),
          unitCost: safeNum(inv.costingPrice, 0)
        };
      })
      .filter(Boolean);

    const grandTotal = items.reduce((s, it) => s + it.unitPrice * it.qty, 0);
    const orderCode = generateCode('ORD');

    const orderPayload = {
      orderCode,
      customerName,
      phone,
      gpsLocation,
      installAtShop,
      paymentMethod: state.cartPayMethod,
      items,
      grandTotal,
      status: 'Pending Confirmation',
      createdAt: Date.now()
    };

    const { payload } = syncPushWithId('orders', orderPayload);
    state.orders[payload.id] = payload;

    const waMsg = [
      `Hello Pushpa Car Gallery! New Spare Parts Order:`,
      `Order ID: ${orderCode}`,
      `Customer: ${customerName} (${phone})`,
      `Install at Shop: ${installAtShop ? 'Yes' : 'Pickup / Delivery'}`,
      `Payment: ${state.cartPayMethod}`,
      ...items.map((it) => `- ${it.name} x${it.qty} (${formatINR(it.unitPrice * it.qty)})`),
      `Total: ${formatINR(grandTotal)}`,
      gpsLocation ? `Location: ${gpsLocation}` : ''
    ]
      .filter(Boolean)
      .join('\n');

    window.open(buildWhatsAppUrl(state.settings.phone || SHOP_INFO.phoneDigits, waMsg), '_blank', 'noopener');

    state.cart = [];
    safeStorage.set('pcg_customer_cart_v1', []);
    renderCart();
    closeCart();
    if (els.trackerQuery) els.trackerQuery.value = orderCode;
    renderTrackerResults(orderCode);
    showToast(`Order ${orderCode} submitted!`, 'success');
  });

  els.trackerForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    renderTrackerResults(els.trackerQuery?.value || '');
  });
}

function initSubscriptions() {
  subscribeNode(
    'services',
    (data) => {
      if (data && Object.keys(data).length > 0) state.services = data;
      else state.services = { ...DEFAULT_SERVICES };
      renderServices();
    },
    DEFAULT_SERVICES
  );

  subscribeNode(
    'inventory',
    (data) => {
      if (data && Object.keys(data).length > 0) state.inventory = data;
      else state.inventory = { ...DEFAULT_INVENTORY };
      renderPartsCatalog();
      renderCart();
    },
    DEFAULT_INVENTORY
  );

  subscribeNode('bookings', (data) => {
    state.bookings = data || {};
    renderBookingCalendar();
    updateLiveStatusBadge();
    if (els.trackerQuery?.value) renderTrackerResults(els.trackerQuery.value);
  });

  subscribeNode('slotLocks', (data) => {
    state.slotLocks = data || {};
    renderBookingCalendar();
  });

  subscribeNode('orders', (data) => {
    state.orders = data || {};
    if (els.trackerQuery?.value) renderTrackerResults(els.trackerQuery.value);
  });

  subscribeNode('settings', (data) => {
    if (data && Object.keys(data).length > 0) {
      state.settings = { ...state.settings, ...data };
      updateLiveStatusBadge();
      renderBookingCalendar();
    }
  });
}

function boot() {
  initScrollChoreography();
  renderVehicleTabs();
  renderServices();
  renderBookingCalendar();
  renderPartsCatalog();
  renderCart();
  updateLiveStatusBadge();
  bindEvents();
  initSubscriptions();
  window.setInterval(updateLiveStatusBadge, 60000);
}

boot();
