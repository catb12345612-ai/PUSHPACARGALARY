// Pushpa Car Gallery - Customer Storefront, Real-Time Slot Booker, Spares Cart & Live Wash Tracker
import { subscribeNode, syncPushWithId, isBackendAvailable } from './firebase-config.js?v=20261215h';
import { DEFAULT_SERVICES, DEFAULT_INVENTORY, DEFAULT_OFFERS, DEFAULT_WASH_JOBS, DEFAULT_SITE_MEDIA, DEFAULT_REVIEWS } from './seed-data.js?v=20261215h';
import {
  SHOP_INFO,
  PART_CATEGORIES,
  TIME_SLOTS,
  WASH_STAGES,
  normalizeWashStage,
  esc,
  sanitizeUrl,
  safeStorage,
  safeNum,
  formatINR,
  formatDurationMMSS,
  computeEffectiveOfferPrice,
  isOfferActiveToday,
  buildWhatsAppUrl,
  buildUpiUri,
  renderQrCode,
  getTodayDateKey,
  getNextDays,
  isShopOpenNow,
  formatDateTime,
  generateCode,
  generateReviewCommentsLocal,
  copyTextSyncFriendly,
  copyAndOpenGoogleReview,
  instantRandomGoogleReview,
  showToast
} from './utils.js?v=20261215h';

const state = {
  services: { ...DEFAULT_SERVICES },
  inventory: { ...DEFAULT_INVENTORY },
  offers: { ...DEFAULT_OFFERS },
  washJobs: {},
  bookings: {},
  slotLocks: {},
  orders: {},
  reviews: { ...DEFAULT_REVIEWS },
  siteMedia: { ...DEFAULT_SITE_MEDIA },
  settings: {
    shopName: SHOP_INFO.name,
    proprietor: SHOP_INFO.proprietor,
    address: SHOP_INFO.address,
    defaultBayCapacity: SHOP_INFO.defaultBayCapacity,
    upiId: SHOP_INFO.upiId,
    phone: SHOP_INFO.phone,
    googleReviewUrl: SHOP_INFO.googleReviewUrl
  },
  vehicleType: 'SUV',
  serviceCategory: 'All',
  selectedServiceIds: ['srv_foam_wash'],
  selectedDate: getTodayDateKey(),
  selectedSlot: '',
  partCategory: 'All',
  partSearch: '',
  cart: safeStorage.get('pcg_customer_cart_v1', []),
  cartPayMethod: 'Pay at Shop',
  reviewRating: 5,
  reviewsLimit: 6,
  reviewsFilterCategory: 'All',
  trackerTimer: null
};

const els = {
  header: document.getElementById('site-header'),
  scrollProgress: document.getElementById('scroll-progress'),
  heroVideoWrap: document.getElementById('hero-video-wrap'),
  liveShopStatus: document.getElementById('live-shop-status'),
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
  reviewsFeed: document.getElementById('customer-reviews-feed'),
  reviewsMoreWrap: document.getElementById('reviews-show-more-wrap'),
  reviewsMoreBtn: document.getElementById('reviews-show-more-btn'),
  cartDrawer: document.getElementById('cart-drawer'),
  cartItemsList: document.getElementById('cart-items-list'),
  cartTotalAmount: document.getElementById('cart-total-amount'),
  cartCountBadge: document.getElementById('cart-count-badge'),
  mobileCartBadge: document.getElementById('mobile-cart-badge'),
  cartUpiBox: document.getElementById('cart-upi-box'),
  cartUpiQr: document.getElementById('cart-upi-qr'),
  cartUpiAmountLabel: document.getElementById('cart-upi-amount-label')
};

function getGoogleReviewUrl() {
  return sanitizeUrl(
    state.siteMedia?.googleReviewUrl || state.settings?.googleReviewUrl || SHOP_INFO.googleReviewUrl,
    SHOP_INFO.googleReviewUrl
  );
}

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
      { threshold: 0.01, rootMargin: '80px 0px' }
    );
    revealTargets.forEach((el) => observer.observe(el));
    window.setTimeout(() => {
      revealTargets.forEach((el) => el.classList.add('is-visible'));
    }, 700);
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
          const scale = 1 + Math.min(0.1, scrollY * 0.00012);
          const translateY = Math.min(40, scrollY * 0.1);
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
      card.style.transform = `perspective(900px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 4).toFixed(2)}deg) translateY(-2px)`;
    });
    card.addEventListener('mouseleave', () => {
      card.style.transform = '';
    });
  });
}

function applySiteMediaAndBrand() {
  const m = state.siteMedia || {};
  const s = state.settings || {};
  const logoSrc = sanitizeUrl(m.logo, 'pushpacarlogo.jpg');

  const brandLogo = document.getElementById('brand-logo-img');
  const footerLogo = document.getElementById('footer-logo-img');
  const favicon = document.getElementById('site-favicon');
  if (brandLogo) brandLogo.src = logoSrc;
  if (footerLogo) footerLogo.src = logoSrc;
  if (favicon) favicon.href = logoSrc;

  const titleEl = document.getElementById('brand-title-text');
  if (titleEl && s.shopName) titleEl.textContent = s.shopName;

  const propEl = document.getElementById('craft-proprietor');
  if (propEl && s.proprietor) propEl.textContent = s.proprietor;

  const addrEl = document.getElementById('location-address-text');
  if (addrEl && s.address) addrEl.textContent = s.address;

  const googleUrl = getGoogleReviewUrl();
  const googleLink = document.getElementById('location-google-link');
  if (googleLink) googleLink.href = googleUrl;
  const custDirectLink = document.getElementById('cust-google-direct-link');
  if (custDirectLink) custDirectLink.href = googleUrl;
  const custQrEl = document.getElementById('cust-google-review-qr');
  if (custQrEl) renderQrCode(custQrEl, googleUrl, 76, '#09090C');

  const phone = s.phone || SHOP_INFO.phone;
  const callLink = document.getElementById('location-call-link');
  if (callLink) {
    callLink.href = `tel:${phone.replace(/\s+/g, '')}`;
    callLink.textContent = `Call ${phone}`;
  }
  const waLink = document.getElementById('footer-whatsapp-link');
  if (waLink) waLink.href = buildWhatsAppUrl(phone, 'Hello Pushpa Car Gallery!');

  const heroVideo = document.getElementById('hero-video');
  const heroSource = document.getElementById('hero-video-source');
  const heroFallback = document.getElementById('hero-fallback-img');
  const posterUrl = sanitizeUrl(m.heroPoster, 'assets/service-ceramic.jpg');
  const videoUrl = String(m.heroVideo || '').trim();

  if (heroVideo) {
    heroVideo.poster = posterUrl;
    if (videoUrl && /\.(mp4|webm|ogg)(\?|$)/i.test(videoUrl)) {
      heroVideo.classList.remove('hidden');
      if (heroFallback) heroFallback.classList.add('hidden');
      if (heroSource && heroSource.getAttribute('src') !== videoUrl) {
        heroSource.setAttribute('src', videoUrl);
        heroVideo.load();
      }
      if (!heroVideo.dataset.errBound) {
        heroVideo.dataset.errBound = '1';
        const showPosterFallback = () => {
          heroVideo.classList.add('hidden');
          if (heroFallback) {
            heroFallback.src = sanitizeUrl(state.siteMedia?.heroPoster, 'assets/service-ceramic.jpg');
            heroFallback.classList.remove('hidden');
          }
        };
        heroVideo.addEventListener('error', showPosterFallback);
        heroSource?.addEventListener('error', showPosterFallback);
      }
    } else if (m.heroPoster) {
      heroVideo.classList.add('hidden');
      if (heroFallback) {
        heroFallback.src = posterUrl;
        heroFallback.classList.remove('hidden');
      }
    }
  }

  const c1Img = document.getElementById('craft-1-img');
  const c1Title = document.getElementById('craft-1-title');
  const c1Desc = document.getElementById('craft-1-desc');
  if (c1Img) c1Img.src = sanitizeUrl(m.craft1Image, 'assets/service-ceramic.jpg');
  if (c1Title && m.craft1Title) c1Title.textContent = m.craft1Title;
  if (c1Desc && m.craft1Desc) c1Desc.textContent = m.craft1Desc;

  const c2Img = document.getElementById('craft-2-img');
  const c2Title = document.getElementById('craft-2-title');
  const c2Desc = document.getElementById('craft-2-desc');
  if (c2Img) c2Img.src = sanitizeUrl(m.craft2Image, 'assets/service-ppf.jpg');
  if (c2Title && m.craft2Title) c2Title.textContent = m.craft2Title;
  if (c2Desc && m.craft2Desc) c2Desc.textContent = m.craft2Desc;
}

function updateLiveStatusBadge() {
  const open = isShopOpenNow();
  const activeJobs = Object.values(state.washJobs || {}).filter(
    (j) => j && j.status !== 'Ready for Pickup' && j.status !== 'Delivered'
  ).length;
  const activeBookings = Object.values(state.bookings || {}).filter(
    (b) => b && b.date === getTodayDateKey() && (b.status === 'In Bay' || b.status === 'Polishing & QC' || b.status === 'Foam Wash / Service In Progress' || b.status === 'Drying & Detailing')
  ).length;
  const activeToday = Math.max(activeJobs, activeBookings);
  const capacity = Math.max(1, safeNum(state.settings?.defaultBayCapacity, SHOP_INFO.defaultBayCapacity));

  if (els.liveShopStatus) {
    els.liveShopStatus.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = `h-2 w-2 rounded-full ${open ? 'bg-emerald-400' : 'bg-amber-400'}`;
    const txt = document.createElement('span');
    txt.textContent = open
      ? `Open (${activeToday}/${capacity} Bays)`
      : 'Booking Open 24/7';
    els.liveShopStatus.appendChild(dot);
    els.liveShopStatus.appendChild(txt);
  }
}

function renderActiveOffersBanner() {
  const strip = document.getElementById('active-offers-strip');
  if (!strip) return;
  const active = Object.values(state.offers || {}).filter((o) => isOfferActiveToday(o));
  if (active.length === 0) {
    strip.classList.add('hidden');
    strip.innerHTML = '';
    return;
  }
  strip.classList.remove('hidden');
  strip.innerHTML = active
    .map((o) => {
      const valLabel =
        o.offerType === 'pct'
          ? `${Math.min(100, Math.round(safeNum(o.value, 0)))}% OFF`
          : o.offerType === 'combo'
            ? `COMBO ${formatINR(o.comboPrice)}`
            : `FLAT ${formatINR(o.value)} OFF`;
      const dateRange = o.startDate || o.endDate ? `${o.startDate || 'Now'} to ${o.endDate || 'Ongoing'}` : 'Limited-Time Studio Offer';
      return `
        <div class="p-4 rounded-2xl bg-gradient-to-br from-[#D98B2B]/20 via-[#111116] to-[#09090C] border border-[#D98B2B]/45 flex items-center justify-between gap-3">
          <div class="min-w-0">
            <span class="inline-block px-2 py-0.5 rounded-full bg-[#D98B2B] text-[#09090C] text-[10px] font-bold">${esc(valLabel)}</span>
            <h4 class="mt-1.5 text-sm font-bold text-white truncate">${esc(o.title)}</h4>
            <p class="text-[11px] text-[#9CA3AF] truncate">${esc(o.scope === 'category' && o.targetValue ? `On ${o.targetValue}` : 'Studio Special')} • ${esc(dateRange)}</p>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderVehicleTabs() {
  document.querySelectorAll('.vehicle-tab').forEach((btn) => {
    const active = btn.dataset.vehicle === state.vehicleType;
    btn.className = active
      ? 'vehicle-tab px-3 sm:px-4 py-2 rounded-xl text-sm font-semibold transition-colors bg-[#D98B2B] text-[#09090C] shadow'
      : 'vehicle-tab px-3 sm:px-4 py-2 rounded-xl text-sm font-semibold transition-colors text-[#9CA3AF] hover:text-white';
  });
  if (els.bookingVehicleLabel) els.bookingVehicleLabel.textContent = state.vehicleType;
}

function renderServices() {
  renderActiveOffersBanner();
  const allServices = Object.values(state.services || {}).filter((s) => s && s.active !== false);
  const categories = ['All', ...new Set(allServices.map((s) => String(s.category || 'Detailing').trim()).filter(Boolean))];
  if (!categories.includes(state.serviceCategory)) state.serviceCategory = 'All';

  if (els.serviceCategoryPills) {
    els.serviceCategoryPills.innerHTML = categories
      .map((cat) => {
        const active = cat === state.serviceCategory;
        return `<button type="button" data-srv-cat="${esc(cat)}" class="px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
          active
            ? 'bg-[#D98B2B] text-[#09090C] border-[#D98B2B]'
            : 'bg-[#09090C] text-[#E5E7EB]/80 border-white/15 hover:border-[#D98B2B]/50'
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
        '<div class="col-span-full p-8 rounded-3xl bg-[#09090C] border border-white/10 text-center text-sm text-[#9CA3AF]">No wash or detailing packages available in this category yet.</div>';
    } else {
      els.servicesGrid.innerHTML = filtered
        .map((srv) => {
          const basePrice = safeNum(srv.prices?.[state.vehicleType], safeNum(srv.prices?.SUV, 0));
          const pricing = computeEffectiveOfferPrice(basePrice, srv, 'service', state.offers);
          const selected = state.selectedServiceIds.includes(srv.id);
          const inclusions = Array.isArray(srv.inclusions) ? srv.inclusions : [];
          const imgSrc = sanitizeUrl(srv.image, 'assets/service-ceramic.jpg');

          return `
            <article class="tilt-card shimmer-ring neu-dark rounded-3xl overflow-hidden flex flex-col">
              <div class="relative h-48 overflow-hidden bg-[#17171D]">
                <img src="${esc(imgSrc)}" alt="${esc(srv.name)}" data-fallback-img="pushpacarlogo.jpg" class="w-full h-full object-cover" loading="lazy" />
                <div class="absolute inset-0 bg-gradient-to-t from-[#09090C] via-transparent to-transparent"></div>
                ${pricing.badgeText ? `<span class="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#D98B2B] text-[#09090C] text-[11px] font-bold shadow">${esc(pricing.badgeText)}</span>` : ''}
                <span class="absolute bottom-3 left-4 text-xs font-semibold text-[#F0B254]">${esc(srv.category)}</span>
                <span class="absolute bottom-3 right-4 text-xs text-[#E5E7EB]/85 tabular-nums">${esc(srv.durationMins || 60)} mins</span>
              </div>
              <div class="p-6 flex-1 flex flex-col">
                <h3 class="font-display text-2xl font-semibold text-white leading-snug">${esc(srv.name)}</h3>
                <p class="mt-2 text-sm text-[#9CA3AF] leading-relaxed">${esc(srv.description)}</p>
                ${
                  inclusions.length
                    ? `<ul class="mt-4 space-y-1.5 text-sm text-[#E5E7EB]/80">${inclusions
                        .slice(0, 4)
                        .map(
                          (inc) =>
                            `<li class="flex items-center gap-2"><span class="w-1.5 h-1.5 rounded-full bg-[#D98B2B] shrink-0"></span><span>${esc(inc)}</span></li>`
                        )
                        .join('')}</ul>`
                    : ''
                }
                <div class="mt-auto pt-5 flex items-center justify-between gap-3 border-t border-white/10">
                  <div>
                    <span class="block text-xs text-[#9CA3AF]">${esc(state.vehicleType)} Rate</span>
                    <span class="font-display text-3xl font-semibold text-[#F0B254] tabular-nums">${esc(formatINR(pricing.finalPrice))}</span>
                    ${pricing.savings > 0 ? `<span class="ml-1.5 text-xs text-[#9CA3AF] line-through tabular-nums">${esc(formatINR(pricing.originalPrice))}</span>` : ''}
                  </div>
                  <button type="button" data-select-srv="${esc(srv.id)}" class="px-4 py-2.5 rounded-xl text-xs font-bold transition-colors ${
                    selected
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white/10 text-white hover:bg-[#D98B2B] hover:text-[#09090C]'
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
        '<p class="text-sm text-amber-400">Select at least one wash or detailing package above.</p>';
    } else {
      els.selectedServicesSummary.innerHTML = chosen
        .map((srv) => {
          const basePrice = safeNum(srv.prices?.[state.vehicleType], 0);
          const pricing = computeEffectiveOfferPrice(basePrice, srv, 'service', state.offers);
          total += pricing.finalPrice;
          return `
            <div class="flex items-center justify-between gap-3 py-1.5">
              <span class="text-white font-medium">${esc(srv.name)}</span>
              <div class="flex items-center gap-3">
                <span class="text-[#F0B254] font-semibold tabular-nums">${esc(formatINR(pricing.finalPrice))}</span>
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
          <button type="button" data-date-key="${esc(d.key)}" class="shrink-0 min-w-[78px] px-3 py-2.5 rounded-2xl border text-center transition-colors ${
            active
              ? 'bg-[#D98B2B] border-[#D98B2B] text-[#09090C]'
              : 'bg-[#09090C] border-white/10 text-[#E5E7EB] hover:border-[#D98B2B]/50'
          }">
            <span class="block text-xs font-semibold opacity-85">${esc(d.dayLabel)}</span>
            <span class="block font-display text-2xl font-bold tabular-nums leading-tight mt-0.5">${esc(d.dateNum)}</span>
            <span class="block text-xs opacity-80">${esc(d.monthLabel)}</span>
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
        <button type="button" ${info.available ? '' : 'disabled'} data-slot-key="${esc(slot.key)}" class="p-3 rounded-2xl border text-left transition-colors ${
          !info.available
            ? 'bg-[#09090C]/50 border-white/5 opacity-55 cursor-not-allowed'
            : isSelected
              ? 'bg-[#D98B2B] border-[#D98B2B] text-[#09090C] shadow-lg'
              : 'bg-[#09090C] border-white/15 text-white hover:border-[#D98B2B]/60'
        }">
          <span class="block text-sm font-bold tabular-nums">${esc(slot.label)}</span>
          <span class="block text-xs font-semibold mt-0.5 ${isSelected ? 'text-[#09090C]' : badgeCls}">${esc(info.label)}</span>
        </button>
      `;
    }).join('');
  }
}

function renderPartsCatalog() {
  const activeItems = Object.values(state.inventory || {}).filter((item) => item && item.active !== false);
  const dynamicCategories = ['All', ...new Set(activeItems.map((i) => String(i.category || '').trim()).filter(Boolean))];
  if (!dynamicCategories.includes(state.partCategory)) state.partCategory = 'All';

  if (els.partsCategoryPills) {
    els.partsCategoryPills.innerHTML = dynamicCategories.map((cat) => {
      const active = cat === state.partCategory;
      return `<button type="button" data-part-cat="${esc(cat)}" class="px-4 py-2 rounded-full text-xs font-semibold border transition-colors ${
        active
          ? 'bg-[#D98B2B] text-[#09090C] border-[#D98B2B]'
          : 'neu-dark-btn text-[#E5E7EB]/85 border-white/10 hover:border-[#D98B2B]/50'
      }">${esc(cat)}</button>`;
    }).join('');
  }

  const query = state.partSearch.trim().toLowerCase();
  const items = activeItems.filter((item) => {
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
      '<div class="col-span-full p-8 rounded-3xl bg-[#09090C] border border-white/10 text-center text-sm text-[#9CA3AF]">No genuine parts matched your filter. Call +91 98480 88319 for instant stock inquiry.</div>';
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
      const baseSell = safeNum(item.sellingPrice, 0);
      const pricing = computeEffectiveOfferPrice(baseSell, item, 'part', state.offers);
      const strikePrice = Math.max(mrp, pricing.savings > 0 ? baseSell : 0);

      return `
        <article class="tilt-card shimmer-ring neu-dark rounded-3xl overflow-hidden flex flex-col">
          <div class="relative h-44 bg-[#17171D] overflow-hidden">
            <img src="${esc(imgSrc)}" alt="${esc(item.name)}" data-fallback-img="pushpacarlogo.jpg" class="w-full h-full object-cover" loading="lazy" />
            <div class="absolute inset-0 bg-gradient-to-t from-[#09090C] via-transparent to-transparent"></div>
            ${pricing.badgeText ? `<span class="absolute top-2.5 left-3 px-2.5 py-0.5 rounded-full bg-[#D98B2B] text-[#09090C] text-[10px] font-bold shadow">${esc(pricing.badgeText)}</span>` : ''}
            <span class="absolute bottom-2.5 left-3.5 text-xs font-semibold ${stockCls}">${esc(stockLabel)}</span>
            <span class="absolute bottom-2.5 right-3.5 text-xs text-[#9CA3AF] tabular-nums">${esc(item.sku)}</span>
          </div>
          <div class="p-5 flex-1 flex flex-col">
            <span class="text-xs font-semibold text-[#F0B254]">${esc(item.category)}</span>
            <h3 class="mt-1 font-display text-xl font-semibold text-white leading-snug">${esc(item.name)}</h3>
            <p class="mt-1.5 text-sm text-[#9CA3AF] line-clamp-2">${esc(item.brandCompatibility || '')}</p>
            ${item.warrantyText ? `<p class="mt-2 text-xs text-emerald-400/90">${esc(item.warrantyText)}</p>` : ''}
            <div class="mt-auto pt-4 border-t border-white/10 flex items-center justify-between gap-2">
              <div>
                <span class="font-display text-2xl font-semibold text-[#F0B254] tabular-nums">${esc(formatINR(pricing.finalPrice))}</span>
                ${strikePrice > pricing.finalPrice ? `<span class="ml-1.5 text-xs text-[#9CA3AF] line-through tabular-nums">${esc(formatINR(strikePrice))}</span>` : ''}
              </div>
              <button type="button" ${outOfStock ? 'disabled' : ''} data-add-cart="${esc(item.id)}" class="px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                outOfStock
                  ? 'bg-white/5 text-[#9CA3AF] cursor-not-allowed'
                  : 'bg-[#D98B2B] text-[#09090C] hover:brightness-110'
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
      if (maxQty <= 0) return null;
      const qty = Math.min(Math.max(1, safeNum(entry.qty, 1)), maxQty);
      const pricing = computeEffectiveOfferPrice(inv.sellingPrice, inv, 'part', state.offers);
      return { ...entry, item: inv, qty, unitPrice: pricing.finalPrice };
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
        .map(({ item, qty, unitPrice }) => {
          const lineTotal = unitPrice * qty;
          total += lineTotal;
          return `
            <div class="p-3.5 rounded-2xl bg-[#09090C] border border-white/10 flex items-center gap-3">
              <img src="${esc(sanitizeUrl(item.image, 'assets/part-spares.jpg'))}" alt="${esc(item.name)}" data-fallback-img="pushpacarlogo.jpg" class="w-14 h-14 rounded-xl object-cover shrink-0" />
              <div class="flex-1 min-w-0">
                <p class="text-sm font-semibold text-white truncate">${esc(item.name)}</p>
                <p class="text-xs text-[#F0B254] tabular-nums mt-0.5">${esc(formatINR(unitPrice))} x ${qty} = ${esc(formatINR(lineTotal))}</p>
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

function getTimingReadout(startedAt, estMins, status) {
  const startMs = safeNum(startedAt, Date.now());
  const totalEstMs = Math.max(1, safeNum(estMins, 45)) * 60000;
  const elapsedMs = Math.max(0, Date.now() - startMs);
  const remainingMs = Math.max(0, totalEstMs - elapsedMs);
  const done = status === 'Ready for Pickup' || status === 'Delivered';
  const remainingText =
    status === 'Delivered'
      ? 'Delivered'
      : status === 'Ready for Pickup'
        ? 'Ready for Pickup!'
        : remainingMs > 0
          ? `~${Math.ceil(remainingMs / 60000)} mins left (${formatDurationMMSS(remainingMs)})`
          : 'Finishing Quality Check';
  return {
    startText: formatDateTime(startMs),
    elapsedText: formatDurationMMSS(elapsedMs),
    remainingText,
    done
  };
}

function renderTrackerResults(queryText) {
  if (!els.trackerResults) return;
  const raw = String(queryText || '').trim();
  const q = raw.toLowerCase();
  const qCompact = q.replace(/[^a-z0-9]/g, '');
  if (!q) {
    els.trackerResults.innerHTML = '';
    return;
  }
  const qDigits = q.replace(/\D/g, '');

  const matchingJobs = Object.values(state.washJobs || {}).filter((j) => {
    if (!j) return false;
    const veh = String(j.vehicleNumber || '').toLowerCase();
    const vehCompact = veh.replace(/[^a-z0-9]/g, '');
    const codeMatch =
      String(j.jobCode || '').toLowerCase().includes(q) ||
      String(j.bookingCode || '').toLowerCase().includes(q);
    const phoneDigits = String(j.phone || '').replace(/\D/g, '');
    const phoneMatch = qDigits.length >= 4 && phoneDigits.includes(qDigits);
    const regMatch = veh.includes(q) || (qCompact.length >= 3 && vehCompact.includes(qCompact));
    return codeMatch || phoneMatch || regMatch;
  });

  const linkedBookingIds = new Set(matchingJobs.map((j) => j.bookingId).filter(Boolean));
  const matchingBookings = Object.values(state.bookings || {}).filter((b) => {
    if (!b || linkedBookingIds.has(b.id)) return false;
    const veh = String(b.vehicleNumber || '').toLowerCase();
    const vehCompact = veh.replace(/[^a-z0-9]/g, '');
    const codeMatch = String(b.bookingCode || '').toLowerCase().includes(q);
    const phoneDigits = String(b.phone || '').replace(/\D/g, '');
    const phoneMatch = qDigits.length >= 4 && phoneDigits.includes(qDigits);
    const regMatch = veh.includes(q) || (qCompact.length >= 3 && vehCompact.includes(qCompact));
    return codeMatch || phoneMatch || regMatch;
  });

  const matchingOrders = Object.values(state.orders || {}).filter((o) => {
    if (!o) return false;
    const codeMatch = String(o.orderCode || '').toLowerCase().includes(q);
    const phoneDigits = String(o.phone || '').replace(/\D/g, '');
    const phoneMatch = qDigits.length >= 4 && phoneDigits.includes(qDigits);
    return codeMatch || phoneMatch;
  });

  if (matchingJobs.length === 0 && matchingBookings.length === 0 && matchingOrders.length === 0) {
    els.trackerResults.innerHTML =
      '<div class="p-6 rounded-3xl neu-dark text-center text-sm text-[#9CA3AF]">No active wash job, booking, or spare parts order found for that vehicle number, code, or phone.</div>';
    return;
  }

  const jobCards = matchingJobs
    .sort((a, b) => safeNum(b.startedAt, 0) - safeNum(a.startedAt, 0))
    .map((j) => {
      const normalized = normalizeWashStage(j.status);
      const stageIndex = Math.max(0, WASH_STAGES.indexOf(normalized));
      const timing = getTimingReadout(j.startedAt, j.estMins, normalized);
      return `
        <div class="p-6 rounded-3xl neu-dark border border-[#D98B2B]/40 space-y-5" data-live-job-id="${esc(j.id)}">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs font-bold text-[#F0B254]">${esc(j.jobCode || j.bookingCode || 'LIVE BAY')}</span>
                <span class="px-2.5 py-0.5 rounded-full bg-white/10 text-xs text-white font-semibold">${esc(j.bay || 'Bay 1')}</span>
                <button type="button" data-copy-track-url="${esc(j.vehicleNumber || j.jobCode || '')}" class="px-2 py-0.5 rounded-full border border-white/15 text-[11px] text-[#E5E7EB] hover:border-[#D98B2B] transition-colors">Copy Tracking Link</button>
              </div>
              <h3 class="mt-1 font-display text-2xl sm:text-3xl font-semibold text-white">${esc(j.vehicleNumber)} ${j.carModel ? `• ${esc(j.carModel)}` : ''}</h3>
              <p class="text-sm text-[#9CA3AF]">${esc(j.customerName)} | ${esc(j.serviceName)}</p>
            </div>
            <div class="text-right">
              <span class="inline-block px-3.5 py-1.5 rounded-full bg-[#D98B2B]/20 text-[#F0B254] text-xs font-bold">${esc(normalized)}</span>
              ${safeNum(j.totalEstimate, 0) > 0 ? `<p class="mt-2 font-display text-2xl font-semibold text-[#F0B254] tabular-nums">Est. ${esc(formatINR(j.totalEstimate))}</p>` : ''}
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div class="p-3.5 rounded-2xl bg-[#09090C] border border-white/10">
              <span class="text-[#9CA3AF] block">Start Time</span>
              <strong class="text-white text-sm mt-0.5 block tabular-nums">${esc(timing.startText)}</strong>
            </div>
            <div class="p-3.5 rounded-2xl bg-[#09090C] border border-white/10">
              <span class="text-[#9CA3AF] block">Elapsed Time</span>
              <strong class="text-white text-sm mt-0.5 block tabular-nums" data-job-elapsed="${esc(j.id)}">${esc(timing.elapsedText)}</strong>
            </div>
            <div class="p-3.5 rounded-2xl bg-[#09090C] border border-[#D98B2B]/35">
              <span class="text-[#9CA3AF] block">Est. Time Remaining</span>
              <strong class="${timing.done ? 'text-emerald-400' : 'text-[#F0B254]'} text-sm mt-0.5 block tabular-nums" data-job-remaining="${esc(j.id)}">${esc(timing.remainingText)}</strong>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            ${WASH_STAGES.map((label, idx) => {
              const completed = idx < stageIndex;
              const current = idx === stageIndex;
              return `
                <div class="p-3 rounded-2xl border transition-colors ${
                  current
                    ? 'bg-[#D98B2B]/20 border-[#D98B2B] text-white shadow-lg'
                    : completed
                      ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                      : 'bg-[#09090C] border-white/10 text-[#9CA3AF]'
                }">
                  <span class="block text-[10px] font-bold uppercase tracking-wider opacity-80">${completed ? 'Done' : current ? 'Current' : `Step ${idx + 1}`}</span>
                  <span class="block text-xs font-semibold mt-0.5 leading-snug">${esc(label)}</span>
                </div>
              `;
            }).join('')}
          </div>
          ${
            timing.done
              ? `<div class="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <span class="text-xs text-emerald-300 font-medium">Loved your ${esc(j.carModel || j.vehicleNumber)} finish? Share a 1-tap review!</span>
                  <div class="flex flex-wrap gap-2">
                    <button type="button" data-tracker-instant-google="${esc(j.serviceName || 'Foam Wash')}" class="px-4 py-2 rounded-xl bg-gradient-to-r from-[#D98B2B] to-[#F0B254] text-[#09090C] text-xs font-bold hover:brightness-110">
                      ⚡ 1-Tap Google Review
                    </button>
                    <button type="button" data-tracker-review="${esc(j.serviceName || 'Foam Wash')}" data-tracker-car="${esc(j.carModel || '')}" data-tracker-name="${esc(j.customerName || '')}" class="px-3.5 py-2 rounded-xl border border-white/15 text-white text-xs font-semibold hover:border-[#D98B2B]">
                      Custom Draft
                    </button>
                  </div>
                </div>`
              : ''
          }
        </div>
      `;
    })
    .join('');

  const bookingCards = matchingBookings
    .map((b) => {
      const normalized = normalizeWashStage(b.status);
      const stageIndex = Math.max(0, WASH_STAGES.indexOf(normalized));
      return `
        <div class="p-6 rounded-3xl neu-dark border border-[#D98B2B]/35 space-y-5">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span class="text-xs font-semibold text-[#F0B254]">${esc(b.bookingCode)}</span>
              <h3 class="font-display text-2xl font-semibold text-white">${esc(b.customerName)} - ${esc(b.vehicleNumber)}</h3>
              <p class="text-sm text-[#9CA3AF]">${esc(b.date)} at ${esc(b.timeSlot)} | ${esc((b.serviceNames || []).join(', '))}</p>
            </div>
            <div class="text-right">
              <span class="px-3.5 py-1.5 rounded-full bg-[#D98B2B]/20 text-[#F0B254] text-xs font-bold">${esc(normalized)}</span>
              <p class="mt-2 font-display text-xl font-semibold text-[#F0B254] tabular-nums">Est. ${esc(formatINR(b.totalEstimate))}</p>
            </div>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            ${WASH_STAGES.map((label, idx) => {
              const done = idx <= stageIndex;
              return `
                <div class="p-3 rounded-2xl border ${
                  done ? 'bg-[#D98B2B]/15 border-[#D98B2B] text-white' : 'bg-[#09090C] border-white/10 text-[#9CA3AF]'
                }">
                  <span class="block text-[10px] font-bold opacity-75">Step ${idx + 1}</span>
                  <span class="block text-xs font-semibold mt-0.5">${esc(label)}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    })
    .join('');

  const orderCards = matchingOrders
    .map((o) => {
      return `
        <div class="p-6 rounded-3xl neu-dark flex flex-wrap items-center justify-between gap-4">
          <div>
            <span class="text-xs font-semibold text-[#F0B254]">Parts Order ${esc(o.orderCode)}</span>
            <h3 class="font-display text-2xl font-semibold text-white">${esc(o.customerName)}</h3>
            <p class="text-sm text-[#9CA3AF]">${esc((o.items || []).map((i) => `${i.name} x${i.qty}`).join(', '))}</p>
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

  els.trackerResults.innerHTML = jobCards + bookingCards + orderCards;
}

function refreshLiveTrackerTimers() {
  if (!els.trackerResults) return;
  const nodes = els.trackerResults.querySelectorAll('[data-live-job-id]');
  nodes.forEach((card) => {
    const id = card.getAttribute('data-live-job-id');
    const j = state.washJobs?.[id];
    if (!j) return;
    const normalized = normalizeWashStage(j.status);
    const timing = getTimingReadout(j.startedAt, j.estMins, normalized);
    const elEl = card.querySelector(`[data-job-elapsed="${CSS.escape(id)}"]`);
    const remEl = card.querySelector(`[data-job-remaining="${CSS.escape(id)}"]`);
    if (elEl) elEl.textContent = timing.elapsedText;
    if (remEl) {
      remEl.textContent = timing.remainingText;
      remEl.className = `${timing.done ? 'text-emerald-400' : 'text-[#F0B254]'} text-sm mt-0.5 block tabular-nums`;
    }
  });
}

function renderReviewsFeed() {
  if (!els.reviewsFeed) return;
  const allPublished = Object.values(state.reviews || {})
    .filter((r) => r && r.published !== false && r.text)
    .sort((a, b) => safeNum(b.createdAt, 0) - safeNum(a.createdAt, 0));

  const avgEl = document.getElementById('reviews-avg-rating');
  const cntEl = document.getElementById('reviews-count-label');
  if (avgEl && allPublished.length > 0) {
    const sum = allPublished.reduce((acc, r) => acc + Math.min(5, Math.max(1, safeNum(r.rating, 5))), 0);
    const avg = (sum / allPublished.length).toFixed(1);
    avgEl.textContent = `${avg} / 5`;
  }
  if (cntEl) {
    cntEl.textContent = `${allPublished.length} Studio & Google Reviews`;
  }

  const pillsEl = document.getElementById('reviews-category-pills');
  if (pillsEl) {
    const cats = ['All', ...new Set(allPublished.map((r) => r.category).filter(Boolean))];
    pillsEl.innerHTML = cats
      .map((cat) => {
        const active = cat === state.reviewsFilterCategory;
        return `<button type="button" data-rev-filter-cat="${esc(cat)}" class="px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
          active
            ? 'bg-[#D98B2B] text-[#09090C] border-[#D98B2B]'
            : 'bg-[#09090C] text-[#E5E7EB]/80 border-white/15 hover:border-[#D98B2B]/50'
        }">${esc(cat)}</button>`;
      })
      .join('');
  }

  const allReviews = allPublished.filter(
    (r) => state.reviewsFilterCategory === 'All' || r.category === state.reviewsFilterCategory
  );

  const visible = allReviews.slice(0, state.reviewsLimit);

  if (visible.length === 0) {
    els.reviewsFeed.innerHTML =
      '<div class="col-span-full p-6 rounded-2xl bg-[#09090C] border border-white/10 text-sm text-[#9CA3AF]">Be the first to share a studio review!</div>';
  } else {
    els.reviewsFeed.innerHTML = visible
      .map((r) => {
        const stars = '★'.repeat(Math.min(5, Math.max(1, safeNum(r.rating, 5))));
        return `
          <article class="p-5 rounded-2xl bg-[#09090C] border border-white/10 flex flex-col justify-between gap-3">
            <div>
              <div class="flex items-center justify-between gap-2 text-xs">
                <span class="text-[#F0B254] tracking-wider">${stars}</span>
                <span class="text-[#9CA3AF]">${esc(r.category || 'Studio Care')}</span>
              </div>
              <p class="mt-3 text-sm text-[#E5E7EB] leading-relaxed">"${esc(r.text)}"</p>
            </div>
            <div class="pt-3 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
              <div>
                <p class="font-semibold text-white">${esc(r.author || 'Verified Guest')}</p>
                <p class="text-[#9CA3AF]">${esc([r.vehicle, r.locality].filter(Boolean).join(' • '))}</p>
              </div>
              <button type="button" data-use-review="${esc(r.id)}" class="px-2.5 py-1.5 rounded-lg bg-white/10 text-[#F0B254] font-semibold hover:bg-[#D98B2B] hover:text-[#09090C] transition-colors">
                1-Tap Google
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  if (els.reviewsMoreWrap) {
    els.reviewsMoreWrap.classList.toggle('hidden', allReviews.length <= state.reviewsLimit);
  }
}

function renderStarPicker() {
  document.querySelectorAll('.rev-star-btn').forEach((btn) => {
    const val = Number(btn.dataset.star);
    btn.className = val <= state.reviewRating ? 'rev-star-btn text-xl text-[#F0B254]' : 'rev-star-btn text-xl text-white/25';
  });
}

async function generateCustomerDraftComment() {
  const category = document.getElementById('rev-cust-cat')?.value || 'All';
  const tone = document.getElementById('rev-cust-tone')?.value || 'Balanced';
  const vehicle = document.getElementById('rev-cust-vehicle')?.value.trim() || '';
  const customerName = document.getElementById('rev-cust-name')?.value.trim() || '';
  const rating = state.reviewRating;
  const textarea = document.getElementById('rev-cust-text');

  if (isBackendAvailable()) {
    try {
      const res = await fetch('/api/reviews/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          count: 1,
          category,
          tone,
          vehicle,
          customerName,
          rating,
          persist: false
        })
      });
      if (res.ok) {
        const json = await res.json();
        if (json.items?.[0]?.text && textarea) {
          textarea.value = json.items[0].text;
          return;
        }
      }
    } catch {
      // Fall back to local generator
    }
  }

  const existingTexts = Object.values(state.reviews || {}).map((r) => r.text);
  const local = generateReviewCommentsLocal({ count: 1, category, tone, vehicle, customerName, rating, existingTexts });
  if (local[0] && textarea) {
    textarea.value = local[0].text;
  }
}

function saveCustomerReview({ openGoogle = false } = {}) {
  const textEl = document.getElementById('rev-cust-text');
  const category = document.getElementById('rev-cust-cat')?.value || 'Studio Care';
  const vehicle = document.getElementById('rev-cust-vehicle')?.value.trim() || '';
  const author = document.getElementById('rev-cust-name')?.value.trim() || 'Khammam Car Owner';
  let text = (textEl?.value || '').trim();

  if (!text) {
    const generated = generateReviewCommentsLocal({ count: 1, category, vehicle, customerName: author, rating: state.reviewRating });
    text = generated[0]?.text || 'Great detailing and genuine service at Pushpa Car Gallery, Khammam.';
    if (textEl) textEl.value = text;
  }

  const reviewPayload = {
    author,
    locality: 'Khammam',
    vehicle,
    category,
    rating: state.reviewRating,
    text,
    published: true,
    source: openGoogle ? 'customer-google-tap' : 'customer-wall',
    createdAt: Date.now()
  };

  const { payload } = syncPushWithId('reviews', reviewPayload);
  state.reviews[payload.id] = payload;
  renderReviewsFeed();

  if (openGoogle) {
    copyAndOpenGoogleReview(text, getGoogleReviewUrl());
  } else {
    showToast('Thank you! Your review is now live on the studio wall.', 'success');
  }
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

    const totalEstimate = chosen.reduce((sum, srv) => {
      const base = safeNum(srv.prices?.[state.vehicleType], 0);
      return sum + computeEffectiveOfferPrice(base, srv, 'service', state.offers).finalPrice;
    }, 0);
    const estMins = chosen.reduce((sum, srv) => sum + Math.max(15, safeNum(srv.durationMins, 45)), 0);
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
      estMins,
      date: state.selectedDate,
      timeSlot: state.selectedSlot,
      gpsLocation,
      totalEstimate,
      status: 'Queued',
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
          <img src="${esc(sanitizeUrl(state.siteMedia?.logo, 'pushpacarlogo.jpg'))}" alt="Pushpa Car Gallery" class="w-10 h-10 rounded-xl object-cover border border-white/15" />
          <div>
            <p class="text-xs font-bold text-emerald-400">Bay Slot Confirmed</p>
            <h4 class="font-display text-2xl font-semibold text-white">Booking ID: ${esc(bookingCode)}</h4>
          </div>
        </div>
        <p class="text-sm text-[#E5E7EB]">
          Reserved for <strong class="text-white">${esc(vehicleNumber)}</strong> on <strong class="text-[#F0B254]">${esc(state.selectedDate)}</strong> at <strong class="text-[#F0B254]">${esc(slotObj ? slotObj.label : state.selectedSlot)}</strong>.
        </p>
        <div class="flex flex-wrap gap-3">
          <a href="${esc(waHref)}" target="_blank" rel="noopener" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#047857] text-white text-xs font-bold hover:bg-[#065f46]">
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
        const pricing = computeEffectiveOfferPrice(inv.sellingPrice, inv, 'part', state.offers);
        return {
          id: inv.id,
          sku: inv.sku,
          name: inv.name,
          qty: entry.qty,
          unitPrice: pricing.finalPrice,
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

    window.open(buildWhatsAppUrl(state.settings.phone || SHOP_INFO.phoneDigits, waMsg), '_blank', 'noopener,noreferrer');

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

  // Reviews & 1-Tap Google Review System
  document.getElementById('hero-instant-google-btn')?.addEventListener('click', () => {
    const picked = instantRandomGoogleReview(state.reviews, getGoogleReviewUrl(), { category: 'All' });
    const textarea = document.getElementById('rev-cust-text');
    if (textarea && picked?.text) textarea.value = picked.text;
  });

  document.getElementById('rev-instant-random-btn')?.addEventListener('click', () => {
    const category = document.getElementById('rev-cust-cat')?.value || 'All';
    const picked = instantRandomGoogleReview(state.reviews, getGoogleReviewUrl(), { category });
    const textarea = document.getElementById('rev-cust-text');
    if (textarea && picked?.text) textarea.value = picked.text;
  });

  document.getElementById('reviews-category-pills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rev-filter-cat]');
    if (!btn) return;
    state.reviewsFilterCategory = btn.dataset.revFilterCat || 'All';
    state.reviewsLimit = 6;
    renderReviewsFeed();
  });

  els.trackerResults?.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy-track-url]');
    if (copyBtn) {
      const code = copyBtn.dataset.copyTrackUrl || '';
      try {
        const url = new URL(window.location.href);
        url.searchParams.set('track', code);
        url.hash = 'tracker';
        if (copyTextSyncFriendly(url.toString())) {
          showToast(`Tracking link copied for ${code}!`, 'success');
        }
      } catch {
        // Ignore URL build error
      }
      return;
    }
    const instantBtn = e.target.closest('[data-tracker-instant-google]');
    if (instantBtn) {
      const picked = instantRandomGoogleReview(state.reviews, getGoogleReviewUrl(), { category: 'All' });
      const textarea = document.getElementById('rev-cust-text');
      if (textarea && picked?.text) textarea.value = picked.text;
      return;
    }
    const btn = e.target.closest('[data-tracker-review]');
    if (!btn) return;
    const carInp = document.getElementById('rev-cust-vehicle');
    const nameInp = document.getElementById('rev-cust-name');
    if (carInp && btn.dataset.trackerCar) carInp.value = btn.dataset.trackerCar;
    if (nameInp && btn.dataset.trackerName) nameInp.value = btn.dataset.trackerName;
    generateCustomerDraftComment();
    document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('rev-star-picker')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-star]');
    if (!btn) return;
    state.reviewRating = Number(btn.dataset.star) || 5;
    renderStarPicker();
  });

  ['rev-cust-cat', 'rev-cust-tone'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => generateCustomerDraftComment());
  });

  document.getElementById('rev-suggest-btn')?.addEventListener('click', () => {
    generateCustomerDraftComment();
  });

  document.getElementById('rev-copy-only-btn')?.addEventListener('click', () => {
    const text = (document.getElementById('rev-cust-text')?.value || '').trim();
    if (!text) {
      showToast('Tap "Generate New Comment Draft" or write a review first.', 'warning');
      return;
    }
    if (copyTextSyncFriendly(text)) {
      showToast('Review text copied to clipboard!', 'success');
    } else {
      showToast('Select the comment text above to copy.', 'info');
    }
  });

  document.getElementById('rev-one-tap-google-btn')?.addEventListener('click', () => {
    saveCustomerReview({ openGoogle: true });
  });

  document.getElementById('rev-save-wall-btn')?.addEventListener('click', () => {
    saveCustomerReview({ openGoogle: false });
  });

  els.reviewsFeed?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-use-review]');
    if (!btn) return;
    const r = state.reviews[btn.dataset.useReview];
    if (r) {
      copyAndOpenGoogleReview(r.text, getGoogleReviewUrl());
    }
  });

  // Delegated fallback handler for dynamically rendered images (avoids inline onerror attributes)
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

  els.reviewsMoreBtn?.addEventListener('click', () => {
    state.reviewsLimit += 6;
    renderReviewsFeed();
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

  subscribeNode(
    'offers',
    (data) => {
      state.offers = data && Object.keys(data).length > 0 ? data : {};
      renderServices();
      renderPartsCatalog();
      renderCart();
    },
    {}
  );

  subscribeNode(
    'washJobs',
    (data) => {
      state.washJobs = data && Object.keys(data).length > 0 ? data : {};
      if (els.trackerQuery?.value) renderTrackerResults(els.trackerQuery.value);
    },
    {}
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

  subscribeNode(
    'siteMedia',
    (data) => {
      if (data && Object.keys(data).length > 0) {
        state.siteMedia = { ...DEFAULT_SITE_MEDIA, ...data };
      } else {
        state.siteMedia = { ...DEFAULT_SITE_MEDIA };
      }
      applySiteMediaAndBrand();
    },
    DEFAULT_SITE_MEDIA
  );

  subscribeNode(
    'reviews',
    (data) => {
      if (data && Object.keys(data).length > 0) {
        state.reviews = data;
      } else {
        state.reviews = { ...DEFAULT_REVIEWS };
      }
      renderReviewsFeed();
    },
    DEFAULT_REVIEWS
  );

  subscribeNode('settings', (data) => {
    if (data && Object.keys(data).length > 0) {
      state.settings = { ...state.settings, ...data };
      updateLiveStatusBadge();
      renderBookingCalendar();
      applySiteMediaAndBrand();
    }
  });
}

function handleTrackQueryParam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const track = (params.get('track') || '').trim();
    if (track && els.trackerQuery) {
      els.trackerQuery.value = track;
      renderTrackerResults(track);
      window.setTimeout(() => {
        document.getElementById('tracker')?.scrollIntoView({ behavior: 'smooth' });
      }, 250);
    }
    if (params.get('review') === '1') {
      window.setTimeout(() => {
        document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' });
      }, 250);
    }
  } catch {
    // Ignore malformed URL params
  }
}

function boot() {
  initScrollChoreography();
  renderVehicleTabs();
  renderServices();
  renderBookingCalendar();
  renderPartsCatalog();
  renderCart();
  renderStarPicker();
  renderReviewsFeed();
  applySiteMediaAndBrand();
  updateLiveStatusBadge();
  bindEvents();
  initSubscriptions();
  handleTrackQueryParam();
  generateCustomerDraftComment();
  window.setInterval(updateLiveStatusBadge, 60000);
  window.setInterval(refreshLiveTrackerTimers, 1000);
}

boot();
