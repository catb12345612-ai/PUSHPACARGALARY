// Pushpa Car Gallery - Default Khammam Catalog, Suppliers, Settings & Sample Activity
import { SHOP_INFO, sha256Hex, getTodayDateKey } from './utils.js?v=20261215h';

export const DEFAULT_SERVICES = {
  srv_foam_wash: {
    id: 'srv_foam_wash',
    name: 'Signature Snow Foam Wash & Vacuum',
    category: 'Foam Wash',
    description: 'pH-neutral thick snow foam soak, high-pressure underbody rinse, alloy wheel decontamination, microfiber towel dry, and interior vacuuming.',
    image: 'assets/service-ceramic.jpg',
    durationMins: 45,
    inclusions: ['pH-Neutral Snow Foam', 'Underbody & Wheel Arch Jet', 'Interior Vacuum & Mat Wash', 'Tyre Dressing'],
    prices: { Hatchback: 499, Sedan: 599, SUV: 699, Luxury: 999 },
    active: true
  },
  srv_interior_spa: {
    id: 'srv_interior_spa',
    name: 'Luxury Cabin Deep Spa & Steam Sanitization',
    category: 'Interior Spa',
    description: 'Deep extraction of fabric/leather upholstery, dashboard UV conditioning, AC vent steam disinfection, and odour neutralization.',
    image: 'assets/part-interior.jpg',
    durationMins: 120,
    inclusions: ['Steam AC Vent Sanitization', 'Leather & Roof Liner Clean', 'UV Matte Dashboard Dress', 'Antibacterial Fogging'],
    prices: { Hatchback: 1499, Sedan: 1799, SUV: 2199, Luxury: 2999 },
    active: true
  },
  srv_teflon_coat: {
    id: 'srv_teflon_coat',
    name: '3M-Grade Teflon Paint Sealant & Gloss',
    category: 'Coatings & Sealants',
    description: 'Multi-stage clay decontamination followed by high-gloss polymer Teflon sealant to shield paint against Khammam summer UV and dust.',
    image: 'assets/service-ceramic.jpg',
    durationMins: 150,
    inclusions: ['Clay Bar Decontamination', 'Single-Stage Gloss Polish', 'Polymer Teflon Sealant', 'Trim Restoration'],
    prices: { Hatchback: 2999, Sedan: 3499, SUV: 4299, Luxury: 5499 },
    active: true
  },
  srv_ceramic_9h: {
    id: 'srv_ceramic_9h',
    name: '9H Nano Ceramic Coating (3-Year Shield)',
    category: 'Coatings & Sealants',
    description: '2-stage paint correction plus dual-layer 9H SiO2 nano ceramic armour delivering deep mirror gloss, hydrophobic beading, and UV defence.',
    image: 'assets/service-ceramic.jpg',
    durationMins: 360,
    inclusions: ['2-Stage Swirl Correction', 'Dual 9H Ceramic Layers', 'Glass & Rim Hydro-Coat', '3-Year Maintenance Card'],
    prices: { Hatchback: 14999, Sedan: 17999, SUV: 21999, Luxury: 27999 },
    active: true
  },
  srv_graphene_9h: {
    id: 'srv_graphene_9h',
    name: 'Ultra-Gloss Graphene Ceramic (5-Year Flagship)',
    category: 'Coatings & Sealants',
    description: 'Flagship graphene-infused ceramic matrix with extreme water-spot resistance, slickness, and deep wet look cured under studio IR lamps.',
    image: 'assets/service-ceramic.jpg',
    durationMins: 480,
    inclusions: ['3-Stage Mirror Correction', 'Graphene + SiO2 Matrix', 'IR Lamp Studio Curing', '5-Year Warranty Certificate'],
    prices: { Hatchback: 21999, Sedan: 24999, SUV: 29999, Luxury: 36999 },
    active: true
  },
  srv_ppf_front: {
    id: 'srv_ppf_front',
    name: 'Self-Healing TPU PPF (Front Impact Kit)',
    category: 'PPF',
    description: '8-mil optically clear self-healing TPU Paint Protection Film for bumper, bonnet, fenders, and ORVMs against highway stone chips.',
    image: 'assets/service-ppf.jpg',
    durationMins: 300,
    inclusions: ['190-Micron Self-Healing TPU', 'Edge-Wrapped Seamless Fit', 'Non-Yellowing Top Coat', '5-Year Film Warranty'],
    prices: { Hatchback: 22999, Sedan: 25999, SUV: 29999, Luxury: 38999 },
    active: true
  },
  srv_ppf_full: {
    id: 'srv_ppf_full',
    name: 'Full-Body Self-Healing TPU PPF Studio Wrap',
    category: 'PPF',
    description: 'Complete vehicle edge-to-edge TPU Paint Protection Film installation in our dust-controlled studio bay for total stone-chip and scratch immunity.',
    image: 'assets/service-ppf.jpg',
    durationMins: 960,
    inclusions: ['Full Body 190-Micron TPU', 'Headlamp & Piano-Black Trim Film', 'Hydrophobic Top Layer', '7-Year Warranty Certificate'],
    prices: { Hatchback: 54999, Sedan: 62999, SUV: 74999, Luxury: 94999 },
    active: true
  },
  srv_scratch_polish: {
    id: 'srv_scratch_polish',
    name: 'Minor Scratch Removal & Rotary Paint Correction',
    category: 'Restoration & Styling',
    description: 'Targeted wet-sanding and dual-action rotary compounding to eliminate key marks, swirl haze, and oxidation without repainting.',
    image: 'assets/service-ceramic.jpg',
    durationMins: 180,
    inclusions: ['Paint Depth Gauge Inspection', 'Targeted Wet Sand & Cut', 'Hologram-Free Final Polish', 'Carnauba Glaze Lock'],
    prices: { Hatchback: 1999, Sedan: 2499, SUV: 2999, Luxury: 3999 },
    active: true
  },
  srv_vinyl_chrome: {
    id: 'srv_vinyl_chrome',
    name: 'Piano Black Roof Wrap & Chrome Delete',
    category: 'Restoration & Styling',
    description: 'Air-release cast automotive vinyl wrap for glossy panoramic roof look, pillar blackout, or sporty chrome-delete accents.',
    image: 'assets/service-ppf.jpg',
    durationMins: 210,
    inclusions: ['Cast Automotive Gloss Vinyl', 'Window Belt & Grille Blackout', 'Zero-Blade Knifeless Tape', 'Clean Peel Removal Guarantee'],
    prices: { Hatchback: 4499, Sedan: 5299, SUV: 6499, Luxury: 8499 },
    active: true
  }
};

export const DEFAULT_SUPPLIERS = {
  sup_hyd_auto: {
    id: 'sup_hyd_auto',
    name: 'Deccan Auto Spares & Accessories',
    contact: 'Ramesh Agarwal',
    phone: '+91 98490 11223',
    city: 'Hyderabad',
    categories: 'Filters & Brakes, Seat Covers, 7D/9D Mats'
  },
  sup_vja_lighting: {
    id: 'sup_vja_lighting',
    name: 'Krishna Automotive Electronics & LED',
    contact: 'Srinivas Rao',
    phone: '+91 98481 44556',
    city: 'Vijayawada',
    categories: 'LED & Lighting, Android Stereos, Dash Cams'
  },
  sup_maruti_oem: {
    id: 'sup_maruti_oem',
    name: 'Telangana Genuine OEM Distributors',
    contact: 'Karthik Reddy',
    phone: '+91 99890 77889',
    city: 'Hyderabad',
    categories: 'Filters & Brakes, Exterior Styling'
  },
  sup_detailing_chem: {
    id: 'sup_detailing_chem',
    name: 'Apex Studio Detailing & Care',
    contact: 'Imran Khan',
    phone: '+91 97010 33445',
    city: 'Khammam',
    categories: 'Car Care & Perfumes, Exterior Styling'
  }
};

export const DEFAULT_INVENTORY = {
  inv_seat_nappa: {
    id: 'inv_seat_nappa',
    sku: 'PCG-SC-001',
    name: 'Bespoke Nappa Quilted Seat Cover Set (5-Seater)',
    category: 'Seat Covers',
    brandCompatibility: 'Maruti Swift, Baleno, Brezza, Creta, Nexon',
    image: 'assets/part-interior.jpg',
    costingPrice: 4600,
    sellingPrice: 6800,
    mrp: 8500,
    stockQty: 9,
    lowStockThreshold: 3,
    supplierId: 'sup_hyd_auto',
    warrantyText: '2-Year Stitching & Peel Warranty',
    active: true
  },
  inv_seat_bucket: {
    id: 'inv_seat_bucket',
    sku: 'PCG-SC-002',
    name: 'Ventilated Perforated Sport Seat Covers (7-Seater)',
    category: 'Seat Covers',
    brandCompatibility: 'Innova Crysta, Ertiga, XUV700, Scorpio-N',
    image: 'assets/part-interior.jpg',
    costingPrice: 6400,
    sellingPrice: 9200,
    mrp: 11500,
    stockQty: 5,
    lowStockThreshold: 2,
    supplierId: 'sup_hyd_auto',
    warrantyText: '2-Year Leatherette Warranty',
    active: true
  },
  inv_mats_7d: {
    id: 'inv_mats_7d',
    sku: 'PCG-MT-003',
    name: 'Custom Fit 7D Diamond Luxury Floor Mats',
    category: '7D/9D Mats',
    brandCompatibility: 'Maruti, Hyundai, Tata, Kia, Toyota (Custom Model)',
    image: 'assets/part-interior.jpg',
    costingPrice: 1950,
    sellingPrice: 3100,
    mrp: 4200,
    stockQty: 14,
    lowStockThreshold: 4,
    supplierId: 'sup_hyd_auto',
    warrantyText: '1-Year Waterproof Backing Warranty',
    active: true
  },
  inv_mats_9d: {
    id: 'inv_mats_9d',
    sku: 'PCG-MT-004',
    name: '9D Edge-to-Edge Dual-Layer Nomad Mats',
    category: '7D/9D Mats',
    brandCompatibility: 'SUV & Sedan Custom Fitment',
    image: 'assets/part-interior.jpg',
    costingPrice: 2800,
    sellingPrice: 4400,
    mrp: 5600,
    stockQty: 3,
    lowStockThreshold: 3,
    supplierId: 'sup_hyd_auto',
    warrantyText: '1-Year Replacement Warranty',
    active: true
  },
  inv_led_h4: {
    id: 'inv_led_h4',
    sku: 'PCG-LD-005',
    name: '150W Dual-Copper Tri-Color LED Headlight Kit (H4/H7)',
    category: 'LED & Lighting',
    brandCompatibility: 'Universal H4 / H7 / H11 / HB3 Sockets',
    image: 'assets/part-led.jpg',
    costingPrice: 2400,
    sellingPrice: 3850,
    mrp: 4999,
    stockQty: 12,
    lowStockThreshold: 4,
    supplierId: 'sup_vja_lighting',
    warrantyText: '2-Year Direct Replacement Warranty',
    active: true
  },
  inv_led_fog: {
    id: 'inv_led_fog',
    sku: 'PCG-LD-006',
    name: 'Bi-LED 3-Inch Projector Fog Lamp Assembly (Pair)',
    category: 'LED & Lighting',
    brandCompatibility: 'Maruti Suzuki, Hyundai, Toyota, Honda',
    image: 'assets/part-led.jpg',
    costingPrice: 3500,
    sellingPrice: 5400,
    mrp: 6800,
    stockQty: 6,
    lowStockThreshold: 2,
    supplierId: 'sup_vja_lighting',
    warrantyText: '18-Month Water-Seal Warranty',
    active: true
  },
  inv_stereo_9: {
    id: 'inv_stereo_9',
    sku: 'PCG-ST-007',
    name: '9-Inch QLED Android Auto & Apple CarPlay Stereo (4GB/64GB)',
    category: 'Android Stereos',
    brandCompatibility: 'OEM Frame Included for Maruti / Hyundai / Tata',
    image: 'assets/part-stereo.jpg',
    costingPrice: 7800,
    sellingPrice: 11800,
    mrp: 14990,
    stockQty: 5,
    lowStockThreshold: 2,
    supplierId: 'sup_vja_lighting',
    warrantyText: '1-Year Brand Service Warranty',
    active: true
  },
  inv_stereo_dsp: {
    id: 'inv_stereo_dsp',
    sku: 'PCG-ST-008',
    name: '10.3-Inch 2K Studio DSP Android Infotainment + 360 Cam Ready',
    category: 'Android Stereos',
    brandCompatibility: 'Universal Multi-Brand OEM Harness',
    image: 'assets/part-stereo.jpg',
    costingPrice: 11200,
    sellingPrice: 16500,
    mrp: 19990,
    stockQty: 2,
    lowStockThreshold: 2,
    supplierId: 'sup_vja_lighting',
    warrantyText: '1-Year Hardware Replacement Warranty',
    active: true
  },
  inv_dashcam_dual: {
    id: 'inv_dashcam_dual',
    sku: 'PCG-DC-009',
    name: '4K Front + 1080p Rear Dual-Channel Wi-Fi Dash Cam',
    category: 'Dash Cams',
    brandCompatibility: 'Universal 12V / Hardwire Parking Mode',
    image: 'assets/part-stereo.jpg',
    costingPrice: 4900,
    sellingPrice: 7499,
    mrp: 9499,
    stockQty: 7,
    lowStockThreshold: 2,
    supplierId: 'sup_vja_lighting',
    warrantyText: '1-Year Official Warranty',
    active: true
  },
  inv_dashcam_mirror: {
    id: 'inv_dashcam_mirror',
    sku: 'PCG-DC-010',
    name: '10-Inch Full-Screen Streaming Rearview Mirror Dash Cam',
    category: 'Dash Cams',
    brandCompatibility: 'Universal OEM Mirror Mount',
    image: 'assets/part-stereo.jpg',
    costingPrice: 4100,
    sellingPrice: 6200,
    mrp: 7999,
    stockQty: 4,
    lowStockThreshold: 2,
    supplierId: 'sup_vja_lighting',
    warrantyText: '1-Year Warranty',
    active: true
  },
  inv_maruti_filter: {
    id: 'inv_maruti_filter',
    sku: 'PCG-FB-011',
    name: 'Maruti Suzuki Genuine Oil + Air + Cabin Filter Service Kit',
    category: 'Filters & Brakes',
    brandCompatibility: 'Swift, Dzire, Baleno, Ignis, WagonR (K-Series)',
    image: 'assets/part-spares.jpg',
    costingPrice: 820,
    sellingPrice: 1290,
    mrp: 1450,
    stockQty: 18,
    lowStockThreshold: 5,
    supplierId: 'sup_maruti_oem',
    warrantyText: '100% Genuine MGP Seal Guarantee',
    active: true
  },
  inv_brake_pads: {
    id: 'inv_brake_pads',
    sku: 'PCG-FB-012',
    name: 'Bosch / OEM Low-Dust Ceramic Front Brake Pad Set',
    category: 'Filters & Brakes',
    brandCompatibility: 'Maruti Baleno / Brezza / Hyundai i20 / Creta',
    image: 'assets/part-spares.jpg',
    costingPrice: 1350,
    sellingPrice: 2150,
    mrp: 2650,
    stockQty: 10,
    lowStockThreshold: 3,
    supplierId: 'sup_maruti_oem',
    warrantyText: '6-Month Manufacturing Defect Warranty',
    active: true
  },
  inv_wiper_bosch: {
    id: 'inv_wiper_bosch',
    sku: 'PCG-FB-013',
    name: 'Bosch ClearAdvantage Frameless Aero Wiper Blades (Pair)',
    category: 'Filters & Brakes',
    brandCompatibility: 'Multi-Brand 14-26 Inch Hook Sizes',
    image: 'assets/part-spares.jpg',
    costingPrice: 480,
    sellingPrice: 850,
    mrp: 1050,
    stockQty: 22,
    lowStockThreshold: 6,
    supplierId: 'sup_maruti_oem',
    warrantyText: 'Genuine Bosch Sealed Pack',
    active: true
  },
  inv_perfume_oud: {
    id: 'inv_perfume_oud',
    sku: 'PCG-CC-014',
    name: 'Atelier Amber & Oud Organic Dashboard Car Perfume',
    category: 'Car Care & Perfumes',
    brandCompatibility: 'Universal Luxury Cabin Fragrance',
    image: 'assets/service-ceramic.jpg',
    costingPrice: 240,
    sellingPrice: 499,
    mrp: 650,
    stockQty: 28,
    lowStockThreshold: 8,
    supplierId: 'sup_detailing_chem',
    warrantyText: '60-Day Long-Lasting Spill-Proof Gel',
    active: true
  },
  inv_microfiber_pack: {
    id: 'inv_microfiber_pack',
    sku: 'PCG-CC-015',
    name: '800 GSM Edgeless Plush Detailing Microfiber Towels (Pack of 3)',
    category: 'Car Care & Perfumes',
    brandCompatibility: 'Safe for Ceramic & PPF Finishes',
    image: 'assets/service-ppf.jpg',
    costingPrice: 310,
    sellingPrice: 599,
    mrp: 799,
    stockQty: 19,
    lowStockThreshold: 5,
    supplierId: 'sup_detailing_chem',
    warrantyText: 'Lint-Free Studio Grade',
    active: true
  },
  inv_spoiler_gloss: {
    id: 'inv_spoiler_gloss',
    sku: 'PCG-EX-016',
    name: 'Gloss Black ABS Rear Roof Spoiler & Shark-Fin Antenna Kit',
    category: 'Exterior Styling',
    brandCompatibility: 'Swift, Baleno, i20, Altroz, Punch',
    image: 'assets/part-led.jpg',
    costingPrice: 1650,
    sellingPrice: 2750,
    mrp: 3500,
    stockQty: 4,
    lowStockThreshold: 2,
    supplierId: 'sup_detailing_chem',
    warrantyText: '3M Automotive Tape Fitment Included',
    active: true
  }
};

export const DEFAULT_SITE_MEDIA = {
  logo: 'pushpacarlogo.jpg',
  heroPoster: 'assets/service-ceramic.jpg',
  heroVideo: 'Man_washing_sports_car_a06be916_1080p.mp4',
  craft1Image: 'assets/service-ceramic.jpg',
  craft1Title: 'Warm-Lit Coating Bays',
  craft1Desc: 'Multi-stage rotary correction and IR-cured 9H ceramic and graphene shielding.',
  craft2Image: 'assets/service-ppf.jpg',
  craft2Title: 'Lounge Hospitality',
  craft2Desc: 'Relax with complimentary tea, coffee, or fresh juice while tracking every bay stage live.',
  googleReviewUrl: SHOP_INFO.googleReviewUrl
};

export const DEFAULT_REVIEWS = {
  rev_seed_1: {
    id: 'rev_seed_1',
    author: 'Rajeshwar K',
    locality: 'Khammam',
    vehicle: 'Hyundai Creta SX',
    category: 'Foam Wash',
    rating: 5,
    text: 'Genuine Maruti and multi-brand spares with proper warranty and transparent pricing. They completed the snow foam wash and 7D mat fitment right on schedule.',
    published: true,
    source: 'verified',
    createdAt: Date.now() - 86400000 * 3
  },
  rev_seed_2: {
    id: 'rev_seed_2',
    author: 'Sandeep Reddy',
    locality: 'Raparthi Nagar',
    vehicle: 'Maruti Swift ZXi',
    category: '9H Ceramic',
    rating: 5,
    text: 'Best detailing studio near Bypass Road. Vijay personally checks the polish finish, and the waiting lounge hospitality is super thoughtful.',
    published: true,
    source: 'verified',
    createdAt: Date.now() - 86400000 * 2
  },
  rev_seed_3: {
    id: 'rev_seed_3',
    author: 'Prashanth Varma',
    locality: 'Bypass Road, Khammam',
    vehicle: 'Toyota Innova Crysta',
    category: 'TPU PPF',
    rating: 5,
    text: 'Got front TPU PPF and a 9-inch QLED Android stereo installed cleanly with zero wire cutting. Very neat bay work and clear billing.',
    published: true,
    source: 'verified',
    createdAt: Date.now() - 86400000
  }
};

export const DEFAULT_OFFERS = {
  off_studio_wash: {
    id: 'off_studio_wash',
    title: 'Weekend Foam & Detailing Saver (10% Off)',
    offerType: 'pct',
    value: 10,
    comboPrice: 0,
    scope: 'category',
    targetValue: 'Foam Wash',
    startDate: '',
    endDate: '',
    active: true
  },
  off_led_flat: {
    id: 'off_led_flat',
    title: 'Flat ₹250 Off LED & Lighting Kits',
    offerType: 'flat',
    value: 250,
    comboPrice: 0,
    scope: 'category',
    targetValue: 'LED & Lighting',
    startDate: '',
    endDate: '',
    active: true
  }
};

export const DEFAULT_WASH_JOBS = (() => {
  const now = Date.now();
  return {
    job_demo_1: {
      id: 'job_demo_1',
      jobCode: 'JOB-101',
      bookingId: 'bkg_demo_1',
      bookingCode: 'PCG-1042',
      vehicleNumber: 'TS04EX4590',
      carModel: 'Hyundai Creta SX',
      vehicleType: 'SUV',
      customerName: 'Srinivas Rao',
      phone: '+91 98482 31045',
      serviceId: 'srv_foam_wash',
      serviceName: 'Signature Snow Foam Wash & Vacuum',
      bay: 'Bay 1',
      estMins: 45,
      startedAt: now - 18 * 60000,
      stageUpdatedAt: now - 8 * 60000,
      status: 'Foam Wash / Service In Progress',
      totalEstimate: 699,
      billed: false
    },
    job_demo_2: {
      id: 'job_demo_2',
      jobCode: 'JOB-102',
      bookingId: '',
      bookingCode: '',
      vehicleNumber: 'TS04FA8821',
      carModel: 'Maruti Baleno Alpha',
      vehicleType: 'Hatchback',
      customerName: 'Ananya Sharma',
      phone: '+91 99491 55210',
      serviceId: 'srv_interior_spa',
      serviceName: 'Luxury Cabin Deep Spa & Steam Sanitization',
      bay: 'Detail Bay',
      estMins: 120,
      startedAt: now - 40 * 60000,
      stageUpdatedAt: now - 10 * 60000,
      status: 'Drying & Detailing',
      totalEstimate: 1499,
      billed: false
    }
  };
})();

export async function buildSeedPayload() {
  const pinHash = await sha256Hex(SHOP_INFO.defaultPin);
  const now = Date.now();
  const today = getTodayDateKey();
  const dayMs = 86400000;

  return {
    services: DEFAULT_SERVICES,
    inventory: DEFAULT_INVENTORY,
    offers: DEFAULT_OFFERS,
    washJobs: DEFAULT_WASH_JOBS,
    suppliers: DEFAULT_SUPPLIERS,
    siteMedia: { ...DEFAULT_SITE_MEDIA },
    reviews: { ...DEFAULT_REVIEWS },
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
      openHour: 9,
      saturdayOpenHour: 10,
      closeHour: 22,
      autoLockMinutes: 15,
      adminPinHash: pinHash
    },
    bookings: {
      bkg_demo_1: {
        id: 'bkg_demo_1',
        bookingCode: 'PCG-1042',
        customerName: 'Srinivas Rao',
        phone: '+91 98482 31045',
        vehicleNumber: 'TS 04 EX 4590',
        vehicleModel: 'Hyundai Creta SX',
        vehicleType: 'SUV',
        serviceIds: ['srv_foam_wash', 'srv_interior_spa'],
        serviceNames: ['Signature Snow Foam Wash & Vacuum', 'Luxury Cabin Deep Spa & Steam Sanitization'],
        date: today,
        timeSlot: '11:00',
        gpsLocation: '',
        totalEstimate: 2898,
        status: 'In Bay',
        createdAt: now - 3600000
      },
      bkg_demo_2: {
        id: 'bkg_demo_2',
        bookingCode: 'PCG-1043',
        customerName: 'Ananya Sharma',
        phone: '+91 99491 55210',
        vehicleNumber: 'TS 04 FA 8821',
        vehicleModel: 'Maruti Baleno Alpha',
        vehicleType: 'Hatchback',
        serviceIds: ['srv_ceramic_9h'],
        serviceNames: ['9H Nano Ceramic Coating (3-Year Shield)'],
        date: today,
        timeSlot: '14:00',
        gpsLocation: '',
        totalEstimate: 14999,
        status: 'Booked',
        createdAt: now - 1800000
      }
    },
    bills: {
      bill_demo_1: {
        id: 'bill_demo_1',
        billNo: 'INV-2601',
        customerName: 'Karthik Reddy',
        phone: '+91 98485 20190',
        vehicleNumber: 'TS 04 EJ 1109',
        items: [
          { id: 'srv_foam_wash', kind: 'service', name: 'Signature Snow Foam Wash & Vacuum (SUV)', qty: 1, unitPrice: 699, unitCost: 140 },
          { id: 'inv_mats_7d', kind: 'part', name: 'Custom Fit 7D Diamond Luxury Floor Mats', qty: 1, unitPrice: 3100, unitCost: 1950 }
        ],
        subtotal: 3799,
        discount: 100,
        gstEnabled: false,
        gstAmount: 0,
        grandTotal: 3699,
        paymentMode: 'UPI',
        cashGiven: 0,
        changeReturned: 0,
        profit: 1609,
        timestamp: now - 2 * dayMs
      },
      bill_demo_2: {
        id: 'bill_demo_2',
        billNo: 'INV-2602',
        customerName: 'Prashanth Varma',
        phone: '+91 97014 66702',
        vehicleNumber: 'TS 04 FE 7700',
        items: [
          { id: 'srv_ceramic_9h', kind: 'service', name: '9H Nano Ceramic Coating (SUV)', qty: 1, unitPrice: 21999, unitCost: 5200 },
          { id: 'inv_perfume_oud', kind: 'part', name: 'Atelier Amber & Oud Organic Dashboard Car Perfume', qty: 1, unitPrice: 499, unitCost: 240 }
        ],
        subtotal: 22498,
        discount: 500,
        gstEnabled: true,
        gstAmount: 3959.64,
        grandTotal: 25958,
        paymentMode: 'Split',
        cashGiven: 10000,
        changeReturned: 0,
        profit: 16558,
        timestamp: now - 1 * dayMs
      },
      bill_demo_3: {
        id: 'bill_demo_3',
        billNo: 'INV-2603',
        customerName: 'Mahesh Babu K',
        phone: '+91 94401 88912',
        vehicleNumber: 'TS 04 DX 3312',
        items: [
          { id: 'inv_led_h4', kind: 'part', name: '150W Dual-Copper Tri-Color LED Headlight Kit (H4/H7)', qty: 1, unitPrice: 3850, unitCost: 2400 },
          { id: 'inv_maruti_filter', kind: 'part', name: 'Maruti Suzuki Genuine Oil + Air + Cabin Filter Service Kit', qty: 1, unitPrice: 1290, unitCost: 820 }
        ],
        subtotal: 5140,
        discount: 0,
        gstEnabled: false,
        gstAmount: 0,
        grandTotal: 5140,
        paymentMode: 'Cash',
        cashGiven: 5500,
        changeReturned: 360,
        profit: 1920,
        timestamp: now - 5400000
      }
    },
    stockLogs: {
      log_demo_1: {
        id: 'log_demo_1',
        itemId: 'inv_mats_7d',
        itemName: 'Custom Fit 7D Diamond Luxury Floor Mats',
        type: 'IN',
        qtyDelta: 15,
        openingStock: 0,
        closingStock: 15,
        unitCost: 1950,
        supplier: 'Deccan Auto Spares & Accessories',
        invoiceRef: 'DAS-409',
        reason: 'Purchase Restock',
        note: 'Opening Stock Invoice #DAS-409',
        timestamp: now - 5 * dayMs
      },
      log_demo_2: {
        id: 'log_demo_2',
        itemId: 'inv_mats_7d',
        itemName: 'Custom Fit 7D Diamond Luxury Floor Mats',
        type: 'SALE',
        qtyDelta: -1,
        openingStock: 15,
        closingStock: 14,
        unitCost: 1950,
        supplier: '',
        invoiceRef: 'INV-2601',
        reason: 'POS Sale',
        note: 'POS Bill INV-2601',
        timestamp: now - 2 * dayMs
      },
      log_demo_3: {
        id: 'log_demo_3',
        itemId: 'inv_led_h4',
        itemName: '150W Dual-Copper Tri-Color LED Headlight Kit (H4/H7)',
        type: 'SALE',
        qtyDelta: -1,
        openingStock: 13,
        closingStock: 12,
        unitCost: 2400,
        supplier: '',
        invoiceRef: 'INV-2603',
        reason: 'POS Sale',
        note: 'POS Bill INV-2603',
        timestamp: now - 5400000
      }
    }
  };
}
