/**
 * Static demo data for "AG Market", a fictional Albanian-language retailer of
 * apparel, footwear and outdoor gear based in Prishtina, shipping across
 * Kosovo, Albania and North Macedonia. prisma/seed.ts turns this into a full
 * working dataset (catalog, stock, customers, orders, reviews, staff activity).
 *
 * Every demo email uses the ag-market.com domain.
 */

export const DOMAIN = 'ag-market.com';

export const COMPANY = {
  storeName: 'AG Market',
  storeDescription:
    'Veshje, këpucë dhe pajisje për qytet dhe natyrë. Tri depo në Kosovë dhe Shqipëri, me dërgesa në gjithë rajonin.',
  storefrontUrl: `https://${DOMAIN}`,
  supportEmail: `support@${DOMAIN}`,
  storeAddress: 'Bulevardi Bill Clinton 12\n10000 Prishtinë\nKosovë',
  taxNumber: '811234567',
  currency: 'EUR',
  timezone: 'Europe/Tirane',
  /** Invoices and emails are written in Albanian unless the order says otherwise. */
  defaultLocale: 'sq',
};

/** VAT applied to every seeded product (Kosovo standard rate). */
export const PRODUCT_TAX_RATE = 18;

export const STAFF = [
  // The four short logins are the demo accounts shown on the sign-in screens.
  {
    email: `admin@${DOMAIN}`,
    name: 'Arben Gashi',
    role: 'Administrator',
    phone: '+383 44 100 100',
  },
  {
    email: `manager@${DOMAIN}`,
    name: 'Blerta Hoxha',
    role: 'Manager',
    phone: '+383 44 100 101',
  },
  {
    email: `worker@${DOMAIN}`,
    name: 'Driton Berisha',
    role: 'Worker',
    phone: '+383 44 100 102',
  },
  {
    email: `intern@${DOMAIN}`,
    name: 'Erza Morina',
    role: 'Intern',
    phone: '+383 44 100 103',
  },
  {
    email: `valon.shala@${DOMAIN}`,
    name: 'Valon Shala',
    role: 'Administrator',
    phone: '+383 45 210 110',
  },
  {
    email: `lirie.kastrati@${DOMAIN}`,
    name: 'Lirie Kastrati',
    role: 'Manager',
    phone: '+383 49 210 111',
  },
  {
    email: `fatos.bytyqi@${DOMAIN}`,
    name: 'Fatos Bytyqi',
    role: 'Manager',
    phone: '+355 69 210 1120',
  },
  {
    email: `gentian.rexhepi@${DOMAIN}`,
    name: 'Gentian Rexhepi',
    role: 'Worker',
    phone: '+383 44 210 113',
  },
  {
    email: `mimoza.hasani@${DOMAIN}`,
    name: 'Mimoza Hasani',
    role: 'Worker',
    phone: '+383 45 210 114',
  },
  {
    email: `besnik.kelmendi@${DOMAIN}`,
    name: 'Besnik Kelmendi',
    role: 'Worker',
    phone: '+383 49 210 115',
  },
  {
    email: `arta.zeqiri@${DOMAIN}`,
    name: 'Arta Zeqiri',
    role: 'Worker',
    phone: '+383 44 210 116',
  },
  {
    email: `petrit.ahmeti@${DOMAIN}`,
    name: 'Petrit Ahmeti',
    role: 'Worker',
    phone: '+383 45 210 117',
    status: 'SUSPENDED',
  },
  {
    email: `jehona.halili@${DOMAIN}`,
    name: 'Jehona Halili',
    role: 'Manager',
    phone: '+383 49 210 118',
    status: 'DEACTIVATED',
  },
] as const;

export const WAREHOUSES = [
  {
    code: 'MAIN',
    name: 'Depoja qendrore Prishtinë',
    active: true,
    address: {
      line1: 'Rruga Lidhja e Prizrenit, Zona Industriale',
      city: 'Prishtinë',
      postalCode: '10000',
      country: 'XK',
    },
  },
  {
    code: 'PRZ',
    name: 'Qendra e përmbushjes Prizren',
    active: true,
    address: {
      line1: 'Rruga e Arbanës 45',
      city: 'Prizren',
      postalCode: '20000',
      country: 'XK',
    },
  },
  {
    code: 'TIR',
    name: 'Pika logjistike Tiranë',
    active: true,
    address: {
      line1: 'Autostrada Tiranë–Durrës, km 7',
      city: 'Tiranë',
      postalCode: '1001',
      country: 'AL',
    },
  },
  {
    code: 'FER',
    name: 'Depoja Ferizaj (e mbyllur)',
    active: false,
    address: {
      line1: 'Rruga e Shkupit 120',
      city: 'Ferizaj',
      postalCode: '70000',
      country: 'XK',
    },
  },
] as const;

export const CATEGORIES: Array<{
  name: string;
  slug: string;
  description: string;
  children: Array<{ name: string; slug: string; active?: boolean }>;
}> = [
  {
    name: 'Veshje',
    slug: 'veshje',
    description: 'Veshje teknike dhe të përditshme.',
    children: [
      { name: 'Duksa dhe bluza', slug: 'duksa-bluza' },
      { name: 'Maica', slug: 'maica' },
      { name: 'Xhaketa', slug: 'xhaketa' },
      { name: 'Pantallona dhe shorce', slug: 'pantallona-shorce' },
    ],
  },
  {
    name: 'Këpucë',
    slug: 'kepuce',
    description: 'Këpucë dhe çizme për rrugë, mal dhe qytet.',
    children: [
      { name: 'Atlete vrapimi', slug: 'atlete-vrapimi' },
      { name: 'Çizme malore', slug: 'cizme-malore' },
      { name: 'Atlete të përditshme', slug: 'atlete-te-perditshme' },
    ],
  },
  {
    name: 'Çanta',
    slug: 'canta',
    description: 'Çanta shpine, çanta udhëtimi dhe organizues.',
    children: [
      { name: 'Çanta shpine', slug: 'canta-shpine' },
      { name: 'Çanta udhëtimi', slug: 'canta-udhetimi' },
    ],
  },
  {
    name: 'Kampim',
    slug: 'kampim',
    description: 'Pajisje për kampim dhe shtigje malore.',
    children: [
      { name: 'Tenda', slug: 'tenda' },
      { name: 'Thasë gjumi', slug: 'thase-gjumi' },
      { name: 'Kuzhinë kampingu', slug: 'kuzhine-kampingu' },
    ],
  },
  {
    name: 'Aksesorë',
    slug: 'aksesore',
    description: 'Gjërat e vogla që e bëjnë udhëtimin.',
    children: [
      { name: 'Kapele dhe kësula', slug: 'kapele-kesula' },
      { name: 'Çorape', slug: 'corape' },
      { name: 'Shishe dhe termose', slug: 'shishe-termose' },
    ],
  },
  {
    name: 'Elektronikë',
    slug: 'elektronike',
    description: 'Llamba, orë dhe energji për natyrë.',
    children: [
      { name: 'Llamba koke', slug: 'llamba-koke' },
      { name: 'Orë GPS', slug: 'ore-gps' },
      { name: 'Bateri portative', slug: 'bateri-portative', active: false },
    ],
  },
];

export const BRANDS = [
  {
    slug: 'ag-market',
    name: 'AG Market',
    description:
      'Linja jonë e brendshme: produkte bazë, të qëndrueshme, me çmime të drejta.',
  },
  {
    slug: 'alpenglow',
    name: 'Alpenglow',
    description: 'Xhaketa teknike dhe izolim të testuar në Alpe.',
  },
  {
    slug: 'trailforge',
    name: 'Trailforge',
    description: 'Këpucë të ndërtuara për ditë të gjata në terren të vështirë.',
  },
  {
    slug: 'urban-nomad',
    name: 'Urban Nomad',
    description: 'Çanta dhe veshje për qytet dhe udhëtim të përditshëm.',
  },
  {
    slug: 'basecamp-co',
    name: 'Basecamp Co.',
    description: 'Tenda, thasë gjumi dhe pajisje kuzhine për kampim.',
  },
  {
    slug: 'lumen-labs',
    name: 'Lumen Labs',
    description: 'Ndriçim i rimbushshëm dhe elektronikë për shtigje.',
  },
  {
    slug: 'driftwood',
    name: 'Driftwood',
    description: 'Maica nga pambuku organik dhe veshje të përditshme.',
  },
  {
    slug: 'summit-wool',
    name: 'Summit Wool',
    description: 'Çorape, kësula dhe shtresa bazë nga leshi merino.',
  },
  {
    slug: 'hydropeak',
    name: 'HydroPeak',
    description: 'Shishe dhe termose të izoluara.',
  },
  {
    slug: 'vertex',
    name: 'Vertex',
    description: 'Orë GPS për vrapues dhe alpinistë.',
  },
  {
    slug: 'oldfield',
    name: 'Oldfield',
    description: 'Markë tradicionale, e hequr nga oferta jonë.',
    active: false,
  },
] as const;

const APPAREL_SIZES = ['XS', 'S', 'M', 'L', 'XL'];
const SHOE_SIZES = ['40', '41', '42', '43', '44', '45'];
const WAIST_SIZES = ['30', '32', '34', '36'];
/** Sleeping bag lengths; the long one carries a small premium in seed.ts. */
export const LONG_SIZE = 'E gjatë';
const BAG_SIZES = ['Standard', LONG_SIZE];

export interface ProductDef {
  sku: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  cost: number;
  discount?: number;
  /** Relative sales popularity, 1 = average. */
  popularity?: number;
  featured?: boolean;
  status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  availability?: 'AVAILABLE' | 'UNAVAILABLE';
  trackInventory?: boolean;
  /** Final stock override: forces a low or empty shelf after the simulation. */
  endStock?: number;
  lowStockThreshold?: number;
  sizes?: string[];
  colors?: string[];
  blurb: string;
}

export const PRODUCTS: ProductDef[] = [
  // Veshje / Duksa
  {
    sku: 'AG-HOODIE-001',
    name: 'Duks me kapuç AG Market',
    brand: 'ag-market',
    category: 'duksa-bluza',
    price: 79,
    cost: 35,
    discount: 59,
    popularity: 3,
    featured: true,
    sizes: APPAREL_SIZES,
    colors: ['E zezë', 'Gri e çelët'],
    blurb: 'Duks pambuku me brendësi të butë, kapuç të veshur dhe xhep para.',
  },
  {
    sku: 'AG-CREW-002',
    name: 'Bluzë me jakë të rrumbullakët AG Market',
    brand: 'ag-market',
    category: 'duksa-bluza',
    price: 64,
    cost: 26,
    popularity: 1.5,
    sizes: APPAREL_SIZES,
    colors: ['Blu e errët', 'Bezhë'],
    blurb: 'Bluzë mesatare nga pambuku organik me manshetë me brinjë.',
  },
  {
    sku: 'UN-ZIP-003',
    name: 'Duks teknik me zinxhir Urban Nomad',
    brand: 'urban-nomad',
    category: 'duksa-bluza',
    price: 98,
    cost: 41,
    popularity: 1.2,
    sizes: APPAREL_SIZES,
    colors: ['Gri antracit'],
    blurb: 'Duks elastik në katër drejtime me xhep të fshehur për telefonin.',
  },
  {
    sku: 'SW-FLEECE-004',
    name: 'Polar me rrjetë Summit Wool',
    brand: 'summit-wool',
    category: 'duksa-bluza',
    price: 119,
    cost: 52,
    discount: 99,
    popularity: 1,
    sizes: APPAREL_SIZES,
    colors: ['Jeshile pylli', 'Ndryshk'],
    blurb:
      'Polar me përzierje merino që merr frymë në ngjitje dhe ngroh në majë.',
  },
  // Veshje / Maica
  {
    sku: 'DW-TEE-010',
    name: 'Maicë organike Driftwood',
    brand: 'driftwood',
    category: 'maica',
    price: 29,
    cost: 9,
    popularity: 4,
    featured: true,
    sizes: APPAREL_SIZES,
    colors: ['E bardhë', 'E zezë', 'Jeshile e zbehtë'],
    blurb: 'Maicë e përditshme nga pambuku organik 180 g/m².',
  },
  {
    sku: 'DW-TEE-011',
    name: 'Maicë me grafikë malesh Driftwood',
    brand: 'driftwood',
    category: 'maica',
    price: 34,
    cost: 11,
    discount: 25,
    popularity: 2.5,
    sizes: APPAREL_SIZES,
    colors: ['Rërë'],
    blurb: 'Stampë me bojë uji e siluetës së Bjeshkëve të Nemuna.',
  },
  {
    sku: 'SW-BASE-012',
    name: 'Maicë bazë merino Summit Wool',
    brand: 'summit-wool',
    category: 'maica',
    price: 69,
    cost: 28,
    popularity: 1.4,
    sizes: APPAREL_SIZES,
    colors: ['E zezë', 'Gri plumbi'],
    blurb: 'Maicë merino 150 g/m² që nuk mban erë për ditë të tëra në shteg.',
  },
  {
    sku: 'AG-LS-013',
    name: 'Bluzë me mëngë të gjata kundër diellit AG Market',
    brand: 'ag-market',
    category: 'maica',
    price: 45,
    cost: 17,
    popularity: 0.8,
    sizes: APPAREL_SIZES,
    colors: ['Qiell'],
    blurb: 'Mbrojtje UPF 50 me vrima për gishtin e madh.',
  },
  // Veshje / Xhaketa
  {
    sku: 'AL-SHELL-020',
    name: 'Xhaketë kundër stuhisë Alpenglow',
    brand: 'alpenglow',
    category: 'xhaketa',
    price: 289,
    cost: 120,
    popularity: 1.3,
    featured: true,
    sizes: APPAREL_SIZES,
    colors: ['E kuqe', 'E zezë'],
    blurb:
      'Xhaketë 3-shtresore e papërshkueshme nga uji, me ventilim nën krah dhe kapuç për helmetë.',
    endStock: 3,
  },
  {
    sku: 'AL-DOWN-021',
    name: 'Xhaketë me pupla 800 Alpenglow',
    brand: 'alpenglow',
    category: 'xhaketa',
    price: 329,
    cost: 140,
    discount: 279,
    popularity: 1.1,
    sizes: APPAREL_SIZES,
    colors: ['E zezë', 'Ulliri'],
    blurb: 'Pupla të certifikuara RDS 800, paketohet në xhepin e vet.',
  },
  {
    sku: 'AG-WIND-022',
    name: 'Xhaketë e lehtë kundër erës AG Market',
    brand: 'ag-market',
    category: 'xhaketa',
    price: 89,
    cost: 32,
    popularity: 1.6,
    sizes: APPAREL_SIZES,
    colors: ['E verdhë', 'Blu e errët'],
    blurb: 'Xhaketë 95 g që palohet në xhepin e gjoksit.',
  },
  {
    sku: 'UN-COMMUTE-023',
    name: 'Parka qyteti Urban Nomad',
    brand: 'urban-nomad',
    category: 'xhaketa',
    price: 249,
    cost: 101,
    popularity: 0.7,
    sizes: APPAREL_SIZES,
    colors: ['E zezë'],
    blurb: 'Parka e izoluar me detaje reflektuese dhe zinxhir dykahësh.',
  },
  // Veshje / Pantallona
  {
    sku: 'AG-HIKE-030',
    name: 'Pantallona shtegu AG Market',
    brand: 'ag-market',
    category: 'pantallona-shorce',
    price: 85,
    cost: 33,
    popularity: 1.5,
    sizes: WAIST_SIZES,
    colors: ['Kaki', 'E zezë'],
    blurb: 'Pantallona softshell elastike me gjunjë të formësuar.',
  },
  {
    sku: 'AG-SHORT-031',
    name: 'Shorce shtegu AG Market',
    brand: 'ag-market',
    category: 'pantallona-shorce',
    price: 55,
    cost: 20,
    discount: 39,
    popularity: 1.2,
    sizes: WAIST_SIZES,
    colors: ['Ulliri'],
    blurb: 'Shorce që thahen shpejt, me xhep me zinxhir.',
  },
  {
    sku: 'UN-CHINO-032',
    name: 'Pantallona chino për biçikletë Urban Nomad',
    brand: 'urban-nomad',
    category: 'pantallona-shorce',
    price: 110,
    cost: 44,
    popularity: 0.6,
    sizes: WAIST_SIZES,
    colors: ['Blu e errët'],
    blurb:
      'Chino me ulëse të përforcuar dhe palosje reflektuese për rrugën drejt punës.',
  },
  // Këpucë
  {
    sku: 'TF-RUN-040',
    name: 'Atlete shtegu Swift Trailforge',
    brand: 'trailforge',
    category: 'atlete-vrapimi',
    price: 149,
    cost: 62,
    popularity: 2,
    featured: true,
    sizes: SHOE_SIZES,
    colors: ['Blu/Portokalli'],
    blurb: 'Atlete të lehta shtegu me dhëmbëza 4 mm dhe pllakë mbrojtëse.',
  },
  {
    sku: 'TF-RUN-041',
    name: 'Atlete rruge Cruiser Trailforge',
    brand: 'trailforge',
    category: 'atlete-vrapimi',
    price: 129,
    cost: 54,
    discount: 99,
    popularity: 1.5,
    sizes: SHOE_SIZES,
    colors: ['E bardhë/Gri'],
    blurb: 'Atlete me amortizim për kilometrat e përditshme në asfalt.',
  },
  {
    sku: 'TF-HIKE-042',
    name: 'Çizme malore Ridge Mid GTX Trailforge',
    brand: 'trailforge',
    category: 'cizme-malore',
    price: 199,
    cost: 85,
    popularity: 1.4,
    sizes: SHOE_SIZES,
    colors: ['Kafe'],
    blurb: 'Çizme mesatare të papërshkueshme nga uji me shollë Vibram.',
  },
  {
    sku: 'TF-HIKE-043',
    name: 'Çizme alpine Pro Trailforge',
    brand: 'trailforge',
    category: 'cizme-malore',
    price: 279,
    cost: 120,
    popularity: 0.6,
    sizes: SHOE_SIZES,
    colors: ['E zezë/E kuqe'],
    blurb: 'Çizme të përshtatshme për krampona në rrugët alpine.',
    endStock: 0,
  },
  {
    sku: 'UN-SNEAK-044',
    name: 'Atlete lëkure Court Urban Nomad',
    brand: 'urban-nomad',
    category: 'atlete-te-perditshme',
    price: 95,
    cost: 38,
    popularity: 1.8,
    sizes: SHOE_SIZES,
    colors: ['E bardhë', 'E zezë'],
    blurb: 'Atlete minimaliste lëkure me shollë nga goma e ricikluar.',
  },
  {
    sku: 'DW-SLIP-045',
    name: 'Këpucë kanavace pa lidhëse Driftwood',
    brand: 'driftwood',
    category: 'atlete-te-perditshme',
    price: 59,
    cost: 21,
    discount: 45,
    popularity: 1,
    sizes: SHOE_SIZES,
    colors: ['Natyrale'],
    blurb: 'Këpucë nga kanavacja organike për ditët e verës.',
  },
  // Çanta
  {
    sku: 'UN-PACK-050',
    name: 'Çantë shpine qyteti 22 L Urban Nomad',
    brand: 'urban-nomad',
    category: 'canta-shpine',
    price: 129,
    cost: 50,
    popularity: 2.2,
    featured: true,
    colors: ['E zezë', 'Gri'],
    blurb:
      'Çantë për laptop me hapje të plotë dhe bazë të papërshkueshme nga uji.',
  },
  {
    sku: 'AG-DAY-051',
    name: 'Çantë shpine ditore 18 L AG Market',
    brand: 'ag-market',
    category: 'canta-shpine',
    price: 59,
    cost: 22,
    popularity: 2.5,
    colors: ['Blu e gjelbër', 'E zezë', 'Portokalli'],
    blurb: 'Çantë e thjeshtë dhe e lehtë me vend për rezervuar uji.',
  },
  {
    sku: 'BC-TREK-052',
    name: 'Çantë ekspedite 55 L Basecamp',
    brand: 'basecamp-co',
    category: 'canta-shpine',
    price: 219,
    cost: 92,
    popularity: 0.8,
    colors: ['Jeshile'],
    blurb: 'Çantë trekingu me shpinë të rregullueshme dhe kapak të heqshëm.',
    endStock: 2,
  },
  {
    sku: 'AG-DUF-053',
    name: 'Çantë udhëtimi ekspedite 60 L AG Market',
    brand: 'ag-market',
    category: 'canta-udhetimi',
    price: 119,
    cost: 45,
    popularity: 1,
    colors: ['E verdhë', 'E zezë'],
    blurb: 'Çantë me veshje TPU dhe rripa shpine.',
  },
  {
    sku: 'UN-WEEK-054',
    name: 'Çantë fundjave Urban Nomad',
    brand: 'urban-nomad',
    category: 'canta-udhetimi',
    price: 149,
    cost: 58,
    popularity: 0.6,
    colors: ['Kafe e çelët'],
    blurb: 'Çantë nga kanavacja e dylluar me ndarje për këpucë.',
  },
  // Kampim
  {
    sku: 'BC-TENT-060',
    name: 'Tendë ultra e lehtë për 2 persona Basecamp',
    brand: 'basecamp-co',
    category: 'tenda',
    price: 389,
    cost: 170,
    discount: 339,
    popularity: 0.9,
    featured: true,
    colors: ['Jeshile'],
    blurb: 'Tendë 1,4 kg për dy persona që qëndron vetë.',
  },
  {
    sku: 'BC-TENT-061',
    name: 'Tendë familjare për 4 persona Basecamp',
    brand: 'basecamp-co',
    category: 'tenda',
    price: 449,
    cost: 195,
    popularity: 0.5,
    colors: ['Gri/Portokalli'],
    blurb: 'Tendë e lartë familjare me dy paradhoma.',
  },
  {
    sku: 'BC-BAG-062',
    name: 'Thes gjumi me pupla -5°C Basecamp',
    brand: 'basecamp-co',
    category: 'thase-gjumi',
    price: 259,
    cost: 108,
    popularity: 0.8,
    sizes: BAG_SIZES,
    blurb: 'Thes gjumi me pupla për tri stinë, me jakë kundër rrymës.',
  },
  {
    sku: 'BC-BAG-063',
    name: 'Thes gjumi sintetik +5°C Basecamp',
    brand: 'basecamp-co',
    category: 'thase-gjumi',
    price: 119,
    cost: 47,
    popularity: 1,
    sizes: BAG_SIZES,
    blurb: 'Thes vere sintetik që mban ngrohtë edhe kur laget.',
  },
  {
    sku: 'BC-STOVE-064',
    name: 'Sobë kampingu Titan Basecamp',
    brand: 'basecamp-co',
    category: 'kuzhine-kampingu',
    price: 69,
    cost: 26,
    popularity: 1.3,
    blurb: 'Sobë kompakte me bombol dhe ndezje piezo.',
  },
  {
    sku: 'BC-COOK-065',
    name: 'Set gatimi titani Basecamp',
    brand: 'basecamp-co',
    category: 'kuzhine-kampingu',
    price: 89,
    cost: 34,
    popularity: 0.9,
    blurb: 'Tenxhere, tigan dhe filxhan që futen brenda njëri-tjetrit.',
  },
  {
    sku: 'BC-MUG-066',
    name: 'Filxhan kampingu i emaluar Basecamp',
    brand: 'basecamp-co',
    category: 'kuzhine-kampingu',
    price: 16,
    cost: 4,
    popularity: 2,
    colors: ['E bardhë', 'Blu'],
    blurb: 'Filxhan klasik i emaluar, 350 ml.',
  },
  // Aksesorë
  {
    sku: 'SW-BEANIE-070',
    name: 'Kësulë merino Summit Wool',
    brand: 'summit-wool',
    category: 'kapele-kesula',
    price: 35,
    cost: 11,
    popularity: 2.5,
    colors: ['E zezë', 'Mustardë', 'Blu e errët'],
    blurb: 'Kësulë e thurur me brinjë nga leshi merino.',
  },
  {
    sku: 'AG-CAP-071',
    name: 'Kapelë me rrjetë AG Market',
    brand: 'ag-market',
    category: 'kapele-kesula',
    price: 25,
    cost: 7,
    discount: 19,
    popularity: 2,
    colors: ['E zezë', 'Ulliri'],
    blurb: 'Kapelë me rrjetë mbrapa dhe logo të qëndisur.',
  },
  {
    sku: 'AL-SUN-072',
    name: 'Kapelë dielli Alpenglow',
    brand: 'alpenglow',
    category: 'kapele-kesula',
    price: 39,
    cost: 13,
    popularity: 0.7,
    sizes: ['S/M', 'L/XL'],
    blurb: 'Kapelë me strehë të gjerë UPF 50 dhe kordon nën mjekër.',
  },
  {
    sku: 'SW-SOCK-073',
    name: 'Çorape malore Summit Wool (2 palë)',
    brand: 'summit-wool',
    category: 'corape',
    price: 28,
    cost: 8,
    popularity: 3.5,
    sizes: ['S', 'M', 'L'],
    blurb: 'Çorape merino me amortizim dhe garanci të përjetshme.',
  },
  {
    sku: 'SW-SOCK-074',
    name: 'Çorape vrapimi Summit Wool (3 palë)',
    brand: 'summit-wool',
    category: 'corape',
    price: 32,
    cost: 9,
    popularity: 2.5,
    sizes: ['S', 'M', 'L'],
    blurb: 'Çorape të lehta e të shkurtra për vrapim.',
  },
  {
    sku: 'HP-BOT-075',
    name: 'Shishe e izoluar 750 ml HydroPeak',
    brand: 'hydropeak',
    category: 'shishe-termose',
    price: 39,
    cost: 12,
    popularity: 3,
    featured: true,
    colors: ['E zezë', 'Akull', 'Koral'],
    blurb: 'Mban pijet të ftohta 24 orë dhe të nxehta 12 orë.',
  },
  {
    sku: 'HP-BOT-076',
    name: 'Shishe e butë shtegu 500 ml HydroPeak',
    brand: 'hydropeak',
    category: 'shishe-termose',
    price: 22,
    cost: 6,
    popularity: 1.5,
    blurb: 'Shishe e butë për jelekët e vrapimit.',
  },
  {
    sku: 'HP-MUG-077',
    name: 'Filxhan udhëtimi HydroPeak',
    brand: 'hydropeak',
    category: 'shishe-termose',
    price: 29,
    cost: 9,
    popularity: 1.2,
    colors: ['E zezë', 'Gur'],
    blurb: 'Filxhan që nuk rrjedh dhe futet në mbajtësen e makinës.',
    endStock: 4,
  },
  // Elektronikë
  {
    sku: 'LL-HEAD-080',
    name: 'Llambë koke Trail 400 Lumen Labs',
    brand: 'lumen-labs',
    category: 'llamba-koke',
    price: 49,
    cost: 18,
    popularity: 2,
    blurb: 'Llambë koke 400 lumen, e rimbushshme me USB-C, me dritë të kuqe.',
  },
  {
    sku: 'LL-HEAD-081',
    name: 'Llambë koke Summit 900 Lumen Labs',
    brand: 'lumen-labs',
    category: 'llamba-koke',
    price: 99,
    cost: 40,
    popularity: 0.8,
    blurb: 'Llambë koke reaktive 900 lumen për vrapim natën.',
  },
  {
    sku: 'VX-WATCH-082',
    name: 'Orë GPS Pace Vertex',
    brand: 'vertex',
    category: 'ore-gps',
    price: 249,
    cost: 125,
    popularity: 0.9,
    featured: true,
    colors: ['E zezë', 'E bardhë'],
    blurb: 'Orë GPS multisport me bateri 14-ditore.',
  },
  {
    sku: 'VX-WATCH-083',
    name: 'Orë GPS Summit Pro Vertex',
    brand: 'vertex',
    category: 'ore-gps',
    price: 499,
    cost: 260,
    discount: 449,
    popularity: 0.4,
    colors: ['Titan'],
    blurb: 'Xham safiri, karikim diellor dhe harta topografike pa internet.',
  },
  // Raste të veçanta të katalogut për panelin e administrimit
  {
    sku: 'LL-BANK-084',
    name: 'Bateri portative 10k Lumen Labs',
    brand: 'lumen-labs',
    category: 'bateri-portative',
    price: 45,
    cost: 19,
    popularity: 0,
    status: 'DRAFT',
    availability: 'UNAVAILABLE',
    blurb: 'Bateri e fortë 10.000 mAh. Del në shitje sezonin e ardhshëm.',
  },
  {
    sku: 'OF-JACKET-085',
    name: 'Xhaketë e dylluar Heritage Oldfield',
    brand: 'oldfield',
    category: 'xhaketa',
    price: 229,
    cost: 98,
    popularity: 0,
    status: 'ARCHIVED',
    availability: 'UNAVAILABLE',
    sizes: APPAREL_SIZES,
    blurb: 'E hequr nga shitja. Mbahet për historikun e porosive.',
  },
  {
    sku: 'AG-GIFT-086',
    name: 'Kartë dhuratë AG Market',
    brand: 'ag-market',
    category: 'aksesore',
    price: 50,
    cost: 0,
    popularity: 1,
    trackInventory: false,
    blurb: 'Kartë dhuratë digjitale që dërgohet me email.',
  },
  {
    sku: 'AG-SAMPLE-087',
    name: 'Mostër e koleksionit të vjeshtës AG Market',
    brand: 'ag-market',
    category: 'duksa-bluza',
    price: 99,
    cost: 40,
    popularity: 0,
    status: 'DRAFT',
    blurb: 'Mostër e brendshme, ende pa çmim për shitje.',
  },
];

export const COUPONS = [
  {
    code: 'MIRESEVINI10',
    name: 'Mirëseardhje 10%',
    description: '10% zbritje në porosinë e parë.',
    type: 'PERCENTAGE',
    value: 10,
  },
  {
    code: 'TRANSPORTFALAS',
    name: 'Transport falas',
    description: 'Transport standard falas, pa vlerë minimale.',
    type: 'FREE_SHIPPING',
    value: 0,
  },
  {
    code: 'KURSE20',
    name: '20 € zbritje mbi 150 €',
    description: '20 € zbritje për porosi mbi 150 €.',
    type: 'FIXED_AMOUNT',
    value: 20,
    minimumOrderValue: 150,
  },
  {
    code: 'PRANVERA25',
    name: 'Ofertë pranvere 25%',
    description: 'Ofertë sezonale, 25% zbritje për gjithçka.',
    type: 'PERCENTAGE',
    value: 25,
    startsInDays: -270,
    endsInDays: -240,
    active: false,
  },
  {
    code: 'BLACKFRIDAY30',
    name: 'Black Friday 30%',
    description:
      '30% zbritje në gjithë dyqanin gjatë fundjavës së Black Friday.',
    type: 'PERCENTAGE',
    value: 30,
    startsInDays: -19,
    endsInDays: -15,
    usageLimit: 500,
  },
  {
    code: 'FESTAT15',
    name: 'Festat 15%',
    description: '15% zbritje për dhurata deri në Vitin e Ri.',
    type: 'PERCENTAGE',
    value: 15,
    minimumOrderValue: 50,
    startsInDays: -10,
    endsInDays: 17,
  },
  {
    code: 'VIP50',
    name: 'VIP 50 € zbritje',
    description: 'Shpërblim besnikërie për klientët më të mirë.',
    type: 'FIXED_AMOUNT',
    value: 50,
    minimumOrderValue: 250,
    usageLimit: 100,
  },
  {
    code: 'VITIIRI2027',
    name: 'Viti i Ri 20%',
    description: 'E planifikuar për janar.',
    type: 'PERCENTAGE',
    value: 20,
    startsInDays: 17,
    endsInDays: 31,
  },
] as const;

/**
 * Home-screen banners in the mobile app. The base copy is Albanian; `en` and
 * `sr` translations are served to shoppers using those languages.
 * Day offsets are relative to seeding time.
 */
export const PROMOTIONS = [
  {
    slug: 'holiday-gifts',
    badge: 'Ofertë festash',
    title: '15% zbritje për dhuratat',
    subtitle: 'Për porosi mbi 50 €, deri në Vitin e Ri.',
    ctaLabel: 'Bli dhurata',
    translations: {
      en: {
        badge: 'Holiday sale',
        title: '15% off holiday gifts',
        subtitle: 'On orders over €50, until New Year.',
        ctaLabel: 'Shop gifts',
      },
      sr: {
        badge: 'Praznična akcija',
        title: '15% popusta na poklone',
        subtitle: 'Za porudžbine preko 50 €, do Nove godine.',
        ctaLabel: 'Kupi poklone',
      },

      de: {
        badge: 'Weihnachtsaktion',
        title: '15 % Rabatt auf Geschenke',
        subtitle: 'Bei Bestellungen über 50 €, bis Neujahr.',
        ctaLabel: 'Geschenke shoppen',
      },
    },
    theme: 'holiday',
    couponCode: 'FESTAT15',
    linkType: 'FEATURED',
    startsInDays: -10,
    endsInDays: 17,
  },
  {
    slug: 'winter-camp',
    badge: 'Zgjedhjet e sezonit',
    title: 'Kampi dimëror, gati',
    subtitle: 'Tenda dhe thasë gjumi për netët e ftohta.',
    ctaLabel: 'Eksploro pajisjet',
    translations: {
      en: {
        badge: 'Season picks',
        title: 'Winter camp, sorted',
        subtitle: 'Tents and sleeping bags rated for the cold.',
        ctaLabel: 'Explore gear',
      },
      sr: {
        badge: 'Izbor sezone',
        title: 'Zimsko kampovanje, rešeno',
        subtitle: 'Šatori i vreće za spavanje za hladne noći.',
        ctaLabel: 'Istraži opremu',
      },

      de: {
        badge: 'Saisonfavoriten',
        title: 'Wintercamping, erledigt',
        subtitle: 'Zelte und Schlafsäcke für kalte Nächte.',
        ctaLabel: 'Ausrüstung entdecken',
      },
    },
    theme: 'night',
    imageSeed: 'winter-camp',
    linkType: 'CATEGORY',
    linkValue: 'kampim',
  },
  {
    slug: 'gps-giveaway',
    badge: 'Dhuratë',
    title: 'Fito një orë GPS',
    subtitle: 'Çdo porosi këtë muaj hyn në short.',
    ctaLabel: 'Shih orët',
    translations: {
      en: {
        badge: 'Giveaway',
        title: 'Win a GPS watch',
        subtitle: 'Every order this month enters the draw.',
        ctaLabel: 'See watches',
      },
      sr: {
        badge: 'Nagradna igra',
        title: 'Osvoji GPS sat',
        subtitle: 'Svaka porudžbina ovog meseca učestvuje u izvlačenju.',
        ctaLabel: 'Pogledaj satove',
      },

      de: {
        badge: 'Gewinnspiel',
        title: 'Gewinne eine GPS-Uhr',
        subtitle:
          'Jede Bestellung in diesem Monat nimmt an der Verlosung teil.',
        ctaLabel: 'Uhren ansehen',
      },
    },
    theme: 'gold',
    linkType: 'CATEGORY',
    linkValue: 'ore-gps',
    endsInDays: 16,
  },
  {
    slug: 'free-shipping',
    badge: 'Transport falas',
    title: 'Transport falas, pa minimum',
    subtitle: 'Përdor kodin TRANSPORTFALAS në pagesë.',
    ctaLabel: 'Fillo blerjet',
    translations: {
      en: {
        badge: 'Free shipping',
        title: 'Free shipping, no minimum',
        subtitle: 'Use code TRANSPORTFALAS at checkout.',
        ctaLabel: 'Start shopping',
      },
      sr: {
        badge: 'Besplatna dostava',
        title: 'Besplatna dostava, bez minimuma',
        subtitle: 'Iskoristi kod TRANSPORTFALAS pri plaćanju.',
        ctaLabel: 'Počni kupovinu',
      },

      de: {
        badge: 'Gratisversand',
        title: 'Gratisversand ohne Mindestbestellwert',
        subtitle: 'Code TRANSPORTFALAS an der Kasse eingeben.',
        ctaLabel: 'Jetzt shoppen',
      },
    },
    theme: 'teal',
    couponCode: 'TRANSPORTFALAS',
    linkType: 'SEARCH',
  },
  {
    slug: 'welcome',
    badge: 'I ri këtu?',
    title: '10% zbritje në porosinë e parë',
    subtitle: 'Një mirëseardhje e vogël nga AG Market.',
    ctaLabel: 'Shih të rejat',
    translations: {
      en: {
        badge: 'New here?',
        title: '10% off your first order',
        subtitle: 'A little welcome from AG Market.',
        ctaLabel: 'Browse new arrivals',
      },
      sr: {
        badge: 'Novi ste ovde?',
        title: '10% popusta na prvu porudžbinu',
        subtitle: 'Mala dobrodošlica od AG Market.',
        ctaLabel: 'Pogledaj novitete',
      },

      de: {
        badge: 'Neu hier?',
        title: '10 % Rabatt auf die erste Bestellung',
        subtitle: 'Ein kleines Willkommen von AG Market.',
        ctaLabel: 'Neuheiten ansehen',
      },
    },
    theme: 'plum',
    couponCode: 'MIRESEVINI10',
    linkType: 'SEARCH',
  },
  {
    // Scheduled: appears automatically when the New Year coupon starts.
    slug: 'new-year',
    badge: 'Viti i Ri',
    title: '20% zbritje për fillim viti',
    subtitle: 'Pajisje të reja për shtigje të reja.',
    ctaLabel: 'Bli në zbritje',
    translations: {
      en: {
        badge: 'New Year',
        title: '20% off to start the year',
        subtitle: 'Fresh gear for fresh trails.',
        ctaLabel: 'Shop the sale',
      },
      sr: {
        badge: 'Nova godina',
        title: '20% popusta za početak godine',
        subtitle: 'Nova oprema za nove staze.',
        ctaLabel: 'Kupi na akciji',
      },

      de: {
        badge: 'Neujahr',
        title: '20 % Rabatt zum Jahresstart',
        subtitle: 'Neue Ausrüstung für neue Wege.',
        ctaLabel: 'Zum Sale',
      },
    },
    theme: 'night',
    couponCode: 'VITIIRI2027',
    linkType: 'SEARCH',
    startsInDays: 17,
    endsInDays: 31,
  },
] as const;

export const TAX_RULES = [
  {
    code: 'XK-TVSH18',
    name: 'TVSH standarde Kosovë 18%',
    rate: 18,
    country: 'XK',
    region: null,
  },
  {
    code: 'XK-TVSH8',
    name: 'TVSH e reduktuar Kosovë 8%',
    rate: 8,
    country: 'XK',
    region: null,
  },
  {
    code: 'AL-TVSH20',
    name: 'TVSH standarde Shqipëri 20%',
    rate: 20,
    country: 'AL',
    region: null,
  },
  {
    code: 'MK-TVSH18',
    name: 'TVSH standarde Maqedoni e Veriut 18%',
    rate: 18,
    country: 'MK',
    region: null,
  },
  {
    code: 'ME-TVSH21',
    name: 'TVSH standarde Mal i Zi 21%',
    rate: 21,
    country: 'ME',
    region: null,
  },
  {
    code: 'AL-TVSH6',
    name: 'TVSH e reduktuar Shqipëri 6% (libra)',
    rate: 6,
    country: 'AL',
    region: null,
    active: false,
  },
] as const;

/** Cities served by next-day delivery and the pickup counter. */
export const NEXT_DAY_CITIES = ['Prishtinë', 'Prizren'];
export const PICKUP_CITY = 'Prishtinë';
/** Cash on delivery is offered in Kosovo only. */
export const COD_COUNTRY = 'XK';
export const FREE_SHIPPING_THRESHOLD = 50;
export const COURIER = 'AG Express';

export const SHIPPING_METHODS = [
  {
    code: 'STANDARD',
    name: 'Transport standard',
    baseRate: 2.5,
    estimatedDays: '2-3',
    description: 'Pako me gjurmim.',
    rules: { freeShippingThreshold: FREE_SHIPPING_THRESHOLD },
  },
  {
    code: 'EXPRESS',
    name: 'Transport ekspres',
    baseRate: 5,
    estimatedDays: '1-2',
    description: 'Korrier me përparësi.',
    rules: {},
  },
  {
    code: 'NEXT_DAY',
    name: 'Dërgesë të nesërmen',
    baseRate: 8,
    estimatedDays: '1',
    description: 'Porosit para orës 14:00, vetëm në Prishtinë dhe Prizren.',
    rules: { cutoff: '14:00', regions: NEXT_DAY_CITIES },
  },
  {
    code: 'PICKUP',
    name: 'Marrje në dyqan',
    baseRate: 0,
    estimatedDays: '0-1',
    description: 'Merre në sportelin e depos në Prishtinë.',
    rules: {},
  },
  {
    code: 'INTL',
    name: 'Dërgesë ndërkombëtare',
    baseRate: 15,
    estimatedDays: '5-10',
    description:
      'E pezulluar derisa të rinegociohet kontrata me transportuesin.',
    rules: {},
    active: false,
  },
] as const;

export const PAYMENT_METHODS = [
  {
    code: 'CARD',
    name: 'Kartelë bankare',
    provider: 'stripe',
    description: 'Visa, Mastercard, Maestro.',
  },
  {
    code: 'PAYPAL',
    name: 'PayPal',
    provider: 'paypal',
    description: 'Paguaj me llogarinë PayPal ose kartelën e lidhur.',
  },
  {
    code: 'APPLE_PAY',
    name: 'Apple Pay',
    provider: 'stripe',
    description: 'Pagesë me një prekje në iOS.',
  },
  {
    code: 'GOOGLE_PAY',
    name: 'Google Pay',
    provider: 'stripe',
    description: 'Pagesë me një prekje në Android.',
  },
  {
    code: 'COD',
    name: 'Pagesë në dorëzim',
    provider: 'manual',
    description: 'Paguaj korrierin kur e merr porosinë. Vetëm në Kosovë.',
  },
  {
    code: 'BANK',
    name: 'Transfertë bankare',
    provider: 'manual',
    description: 'Porosia dërgohet pasi të konfirmohet pagesa.',
    active: false,
  },
] as const;

export const FIRST_NAMES = [
  'Arbër',
  'Besart',
  'Blerina',
  'Dafina',
  'Drilon',
  'Edona',
  'Elira',
  'Fatlum',
  'Flaka',
  'Gresa',
  'Ilir',
  'Jeta',
  'Kaltrina',
  'Labinot',
  'Leart',
  'Lindita',
  'Lirim',
  'Njomza',
  'Qëndrim',
  'Rina',
  'Rron',
  'Shpend',
  'Shqipe',
  'Teuta',
  'Uran',
  'Valbona',
  'Vesa',
  'Yll',
  'Zana',
  'Agon',
  'Albulena',
  'Besa',
  'Dren',
  'Era',
  'Fjolla',
  'Granit',
  'Hana',
  'Ilirjana',
  'Klea',
  'Endrit',
];

export const LAST_NAMES = [
  'Krasniqi',
  'Gashi',
  'Berisha',
  'Morina',
  'Shala',
  'Hoxha',
  'Kelmendi',
  'Bytyqi',
  'Rexhepi',
  'Hasani',
  'Ahmeti',
  'Zeqiri',
  'Halili',
  'Kastrati',
  'Mustafa',
  'Sylejmani',
  'Ismaili',
  'Osmani',
  'Bajrami',
  'Hyseni',
  'Dervishi',
  'Spahiu',
  'Avdiu',
  'Musliu',
  'Selimi',
  'Shehu',
  'Murati',
  'Kryeziu',
  'Pllana',
  'Çela',
];

export const CITIES = [
  {
    city: 'Prishtinë',
    country: 'XK',
    region: 'Prishtinë',
    postal: ['10000', '10010', '10020', '10030'],
    streets: [
      'Bulevardi Nënë Tereza',
      'Rruga Agim Ramadani',
      'Rruga Garibaldi',
      'Bulevardi Bill Clinton',
      'Rruga Luan Haradinaj',
    ],
    phone: '+383 44',
    weight: 8,
  },
  {
    city: 'Prizren',
    country: 'XK',
    region: 'Prizren',
    postal: ['20000'],
    streets: [
      'Rruga Remzi Ademaj',
      'Rruga Adem Jashari',
      'Rruga e Shadërvanit',
    ],
    phone: '+383 45',
    weight: 3,
  },
  {
    city: 'Pejë',
    country: 'XK',
    region: 'Pejë',
    postal: ['30000'],
    streets: ['Rruga Mbretëresha Teuta', 'Rruga Eliot Engel'],
    phone: '+383 49',
    weight: 2,
  },
  {
    city: 'Gjakovë',
    country: 'XK',
    region: 'Gjakovë',
    postal: ['50000'],
    streets: ['Rruga Nëna Tereze', 'Rruga Ismail Qemali'],
    phone: '+383 44',
    weight: 1.5,
  },
  {
    city: 'Ferizaj',
    country: 'XK',
    region: 'Ferizaj',
    postal: ['70000'],
    streets: ['Rruga Dëshmorët e Kombit', 'Rruga Ahmet Kaçiku'],
    phone: '+383 45',
    weight: 1.5,
  },
  {
    city: 'Gjilan',
    country: 'XK',
    region: 'Gjilan',
    postal: ['60000'],
    streets: ['Bulevardi i Pavarësisë', 'Rruga Adem Jashari'],
    phone: '+383 49',
    weight: 1.2,
  },
  {
    city: 'Mitrovicë',
    country: 'XK',
    region: 'Mitrovicë',
    postal: ['40000'],
    streets: ['Rruga Mbretëresha Teuta', 'Rruga Bislim Bajgora'],
    phone: '+383 44',
    weight: 1,
  },
  {
    city: 'Tiranë',
    country: 'AL',
    region: 'Tiranë',
    postal: ['1001', '1010', '1019'],
    streets: [
      'Rruga e Kavajës',
      'Bulevardi Dëshmorët e Kombit',
      'Rruga Myslym Shyri',
    ],
    phone: '+355 69',
    weight: 3,
  },
  {
    city: 'Durrës',
    country: 'AL',
    region: 'Durrës',
    postal: ['2001', '2003'],
    streets: ['Rruga Taulantia', 'Bulevardi Epidamn'],
    phone: '+355 68',
    weight: 1,
  },
  {
    city: 'Shkodër',
    country: 'AL',
    region: 'Shkodër',
    postal: ['4001'],
    streets: ['Rruga Kolë Idromeno', 'Bulevardi Skënderbeu'],
    phone: '+355 67',
    weight: 0.8,
  },
  {
    city: 'Tetovë',
    country: 'MK',
    region: 'Pollog',
    postal: ['1200'],
    streets: ['Rruga Ilindeni', 'Rruga e Ilirëve'],
    phone: '+389 70',
    weight: 1,
  },
  {
    city: 'Shkup',
    country: 'MK',
    region: 'Shkup',
    postal: ['1000'],
    streets: ['Bulevardi Ilinden', 'Rruga Skënderbeu'],
    phone: '+389 71',
    weight: 1,
  },
];

export const REVIEW_TEMPLATES: Record<
  number,
  Array<{ title: string; content: string }>
> = {
  5: [
    {
      title: 'Pikërisht çfarë doja',
      content:
        'Cilësi e shkëlqyer dhe arriti dy ditë pas porosisë. Do ta blej përsëri.',
    },
    {
      title: 'Blerja më e mirë e vitit',
      content:
        'E përdor çdo fundjavë që kur arriti. Po qëndron në gjendje perfekte.',
    },
    {
      title: 'Masë e përsosur',
      content:
        'Masa është e saktë dhe shumë e rehatshme. Ngjyra përputhet me fotot.',
    },
    {
      title: 'Ia vlen çdo cent',
      content: 'Pak më i shtrenjtë se të tjerët, por cilësia duket menjëherë.',
    },
    {
      title: 'E dua shumë',
      content:
        'Bleva një edhe për partnerin. Dërgesë e shpejtë nga depoja në Prishtinë.',
    },
  ],
  4: [
    {
      title: 'Shumë mirë',
      content:
        'Produkt i fortë. Paketimi mund të ishte më pak, por përndryshe jam i kënaqur.',
    },
    {
      title: 'I mirë, por pak i vogël',
      content:
        'Cilësi e mirë, por herës tjetër do të marr një masë më të madhe.',
    },
    {
      title: 'E kryen punën',
      content:
        'Funksionon siç përshkruhet. U desh një javë të arrijë në Tiranë.',
    },
    {
      title: 'I kënaqur në përgjithësi',
      content: 'I rehatshëm dhe i punuar mirë. Do të doja më shumë ngjyra.',
    },
  ],
  3: [
    {
      title: 'Në rregull',
      content: 'Cilësi mesatare për çmimin. Asgjë e veçantë.',
    },
    {
      title: 'Ndjenja të përziera',
      content: 'Duket bukur, por zinxhiri duket i dobët.',
    },
  ],
  2: [
    {
      title: 'I zhgënjyer',
      content: 'Qepjet u liruan pas një muaji përdorimi.',
    },
    {
      title: 'Jo si në foto',
      content: 'Ngjyra është shumë më e errët se në faqe.',
    },
  ],
  1: [
    {
      title: 'E ktheva',
      content:
        'Arriti i dëmtuar dhe shërbimi i klientit u përgjigj pas një jave.',
    },
    {
      title: 'Cilësi e dobët',
      content: 'U shqye në shëtitjen e dytë. Kërkova rimbursim.',
    },
  ],
};

export const SPAM_REVIEWS = [
  {
    title: 'ORË TË LIRA!!!',
    content:
      'Vizitoni faqen time për kopje me zbritje, çmimet më të mira të garantuara.',
  },
  { title: 'asdf', content: 'test test test' },
];

export const ORDER_NOTES = [
  'Ju lutem lëreni pakon te portieri.',
  'Është dhuratë, ju lutem mos e përfshini faturën.',
  'Më telefononi para dërgesës, zilja nuk punon.',
  'Dërgojeni pas orës 17:00 nëse është e mundur.',
  'A mund ta mbështillni si dhuratë?',
];

export const INTERNAL_NOTES = [
  'Klienti telefonoi për të konfirmuar adresën.',
  'Dërgesa e ndarë u miratua nga menaxheri.',
  'U shënua për kontroll mashtrimi, u pastrua.',
  'Zëvendësim për artikullin e dëmtuar në porosinë e mëparshme.',
  'Klient VIP, shtoni një shënim të shkruar me dorë.',
];
