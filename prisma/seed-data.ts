/**
 * Static demo data for "Northwind Outfitters", a fictional outdoor and
 * lifestyle retailer. prisma/seed.ts turns this into a full working dataset
 * (catalog, stock, customers, orders, reviews, staff activity).
 */

export const COMPANY = {
  storeName: 'Northwind Outfitters',
  storeDescription:
    'Outdoor apparel, footwear and gear for city and trail. Three warehouses across Central Europe, shipping EU-wide.',
  storefrontUrl: 'https://shop.northwind.example.test',
  supportEmail: 'support@example.test',
  storeAddress: 'Váci út 18\n1056 Budapest\nHungary',
  taxNumber: 'HU12345678',
  currency: 'USD',
  timezone: 'Europe/Budapest',
};

export const STAFF = [
  // Existing login accounts are kept as-is; these add a realistic team around them.
  { email: 'admin@example.test', name: 'Admin User', role: 'Administrator', phone: '+36 1 555 0100' },
  { email: 'manager@example.test', name: 'Manager User', role: 'Manager', phone: '+36 1 555 0101' },
  { email: 'worker@example.test', name: 'Worker User', role: 'Worker', phone: '+36 1 555 0102' },
  { email: 'eszter.kovacs@example.test', name: 'Eszter Kovács', role: 'Administrator', phone: '+36 30 555 0110' },
  { email: 'daniel.weber@example.test', name: 'Daniel Weber', role: 'Manager', phone: '+43 660 555 0111' },
  { email: 'lena.horvath@example.test', name: 'Lena Horváth', role: 'Manager', phone: '+36 20 555 0112' },
  { email: 'marco.rossi@example.test', name: 'Marco Rossi', role: 'Worker', phone: '+36 70 555 0113' },
  { email: 'anna.nagy@example.test', name: 'Anna Nagy', role: 'Worker', phone: '+36 30 555 0114' },
  { email: 'tomas.novak@example.test', name: 'Tomáš Novák', role: 'Worker', phone: '+43 664 555 0115' },
  { email: 'sofia.berg@example.test', name: 'Sofia Berg', role: 'Worker', phone: '+36 20 555 0116' },
  { email: 'peter.szabo@example.test', name: 'Péter Szabó', role: 'Worker', phone: '+36 70 555 0117', status: 'SUSPENDED' },
  { email: 'julia.meyer@example.test', name: 'Julia Meyer', role: 'Manager', phone: '+43 676 555 0118', status: 'DEACTIVATED' },
  { email: 'intern@example.test', name: 'Support Intern', role: 'Intern' },
] as const;

export const WAREHOUSES = [
  { code: 'MAIN', name: 'Main Warehouse', active: true, address: { line1: 'Gubacsi út 6', city: 'Budapest', postalCode: '1097', country: 'HU' } },
  { code: 'DEB', name: 'Debrecen Fulfilment Center', active: true, address: { line1: 'Mikepércsi út 132', city: 'Debrecen', postalCode: '4030', country: 'HU' } },
  { code: 'VIE', name: 'Vienna Hub', active: true, address: { line1: 'Laxenburger Straße 220', city: 'Wien', postalCode: '1230', country: 'AT' } },
  { code: 'SZE', name: 'Szeged Overflow (closed)', active: false, address: { line1: 'Dorozsmai út 10', city: 'Szeged', postalCode: '6728', country: 'HU' } },
] as const;

export const CATEGORIES: Array<{
  name: string;
  slug: string;
  description: string;
  children: Array<{ name: string; slug: string; active?: boolean }>;
}> = [
  {
    name: 'Apparel',
    slug: 'apparel',
    description: 'Technical and everyday clothing.',
    children: [
      { name: 'Hoodies & Sweatshirts', slug: 'hoodies-sweatshirts' },
      { name: 'T-Shirts', slug: 't-shirts' },
      { name: 'Jackets', slug: 'jackets' },
      { name: 'Pants & Shorts', slug: 'pants-shorts' },
    ],
  },
  {
    name: 'Footwear',
    slug: 'footwear',
    description: 'Shoes and boots for road, trail and town.',
    children: [
      { name: 'Running Shoes', slug: 'running-shoes' },
      { name: 'Hiking Boots', slug: 'hiking-boots' },
      { name: 'Casual Sneakers', slug: 'casual-sneakers' },
    ],
  },
  {
    name: 'Bags & Packs',
    slug: 'bags-packs',
    description: 'Daypacks, travel bags and organisers.',
    children: [
      { name: 'Backpacks', slug: 'backpacks' },
      { name: 'Duffel Bags', slug: 'duffel-bags' },
    ],
  },
  {
    name: 'Outdoor Gear',
    slug: 'outdoor-gear',
    description: 'Camping and trail equipment.',
    children: [
      { name: 'Tents', slug: 'tents' },
      { name: 'Sleeping Bags', slug: 'sleeping-bags' },
      { name: 'Camp Kitchen', slug: 'camp-kitchen' },
    ],
  },
  {
    name: 'Accessories',
    slug: 'accessories',
    description: 'The small things that make the trip.',
    children: [
      { name: 'Hats & Beanies', slug: 'hats-beanies' },
      { name: 'Socks', slug: 'socks' },
      { name: 'Bottles & Flasks', slug: 'bottles-flasks' },
    ],
  },
  {
    name: 'Electronics',
    slug: 'electronics',
    description: 'Lights, watches and power for the outdoors.',
    children: [
      { name: 'Headlamps', slug: 'headlamps' },
      { name: 'GPS Watches', slug: 'gps-watches' },
      { name: 'Power Banks', slug: 'power-banks', active: false },
    ],
  },
];

export const BRANDS = [
  { slug: 'northwind', name: 'Northwind', description: 'Our in-house label: durable basics at fair prices.' },
  { slug: 'alpenglow', name: 'Alpenglow', description: 'Alpine-tested technical shells and insulation.' },
  { slug: 'trailforge', name: 'Trailforge', description: 'Footwear engineered for long days on rough ground.' },
  { slug: 'urban-nomad', name: 'Urban Nomad', description: 'Commuter bags and city-ready apparel.' },
  { slug: 'basecamp-co', name: 'Basecamp Co.', description: 'Tents, sleeping systems and camp kitchen gear.' },
  { slug: 'lumen-labs', name: 'Lumen Labs', description: 'Rechargeable lighting and trail electronics.' },
  { slug: 'driftwood', name: 'Driftwood', description: 'Organic cotton tees and lifestyle wear.' },
  { slug: 'summit-wool', name: 'Summit Wool', description: 'Merino socks, beanies and base layers.' },
  { slug: 'hydropeak', name: 'HydroPeak', description: 'Insulated bottles and flasks.' },
  { slug: 'vertex', name: 'Vertex', description: 'GPS watches for runners and climbers.' },
  { slug: 'oldfield', name: 'Oldfield', description: 'Heritage brand, discontinued in our range.', active: false },
] as const;

const APPAREL_SIZES = ['XS', 'S', 'M', 'L', 'XL'];
const SHOE_SIZES = ['40', '41', '42', '43', '44', '45'];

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
  // Apparel / Hoodies
  { sku: 'NW-HOODIE-001', name: 'Northwind Hoodie', brand: 'northwind', category: 'hoodies-sweatshirts', price: 79, cost: 35, discount: 59, popularity: 3, featured: true, sizes: APPAREL_SIZES, colors: ['Black', 'Heather Grey'], blurb: 'Brushed-back cotton fleece hoodie with a lined hood and kangaroo pocket.' },
  { sku: 'NW-CREW-002', name: 'Northwind Crewneck Sweatshirt', brand: 'northwind', category: 'hoodies-sweatshirts', price: 64, cost: 26, popularity: 1.5, sizes: APPAREL_SIZES, colors: ['Navy', 'Oatmeal'], blurb: 'Midweight crewneck in organic cotton with ribbed cuffs.' },
  { sku: 'UN-ZIP-003', name: 'Urban Nomad Tech Zip Hoodie', brand: 'urban-nomad', category: 'hoodies-sweatshirts', price: 98, cost: 41, popularity: 1.2, sizes: APPAREL_SIZES, colors: ['Charcoal'], blurb: 'Four-way stretch zip hoodie with a hidden phone pocket.' },
  { sku: 'SW-FLEECE-004', name: 'Summit Wool Grid Fleece', brand: 'summit-wool', category: 'hoodies-sweatshirts', price: 119, cost: 52, discount: 99, popularity: 1, sizes: APPAREL_SIZES, colors: ['Forest', 'Rust'], blurb: 'Grid-back merino blend fleece that breathes on the climb and warms at the top.' },
  // Apparel / T-Shirts
  { sku: 'DW-TEE-010', name: 'Driftwood Organic Tee', brand: 'driftwood', category: 't-shirts', price: 29, cost: 9, popularity: 4, featured: true, sizes: APPAREL_SIZES, colors: ['White', 'Black', 'Sage'], blurb: 'Everyday tee in 180 gsm organic cotton.' },
  { sku: 'DW-TEE-011', name: 'Driftwood Mountain Graphic Tee', brand: 'driftwood', category: 't-shirts', price: 34, cost: 11, discount: 25, popularity: 2.5, sizes: APPAREL_SIZES, colors: ['Sand'], blurb: 'Water-based screen print of the Tatra skyline.' },
  { sku: 'SW-BASE-012', name: 'Summit Wool Merino Base Tee', brand: 'summit-wool', category: 't-shirts', price: 69, cost: 28, popularity: 1.4, sizes: APPAREL_SIZES, colors: ['Black', 'Slate'], blurb: '150 gsm merino tee that resists odour for days on the trail.' },
  { sku: 'NW-LS-013', name: 'Northwind Long Sleeve Sun Shirt', brand: 'northwind', category: 't-shirts', price: 45, cost: 17, popularity: 0.8, sizes: APPAREL_SIZES, colors: ['Sky'], blurb: 'UPF 50 long sleeve with thumb loops.' },
  // Apparel / Jackets
  { sku: 'AG-SHELL-020', name: 'Alpenglow Storm Shell Jacket', brand: 'alpenglow', category: 'jackets', price: 289, cost: 120, popularity: 1.3, featured: true, sizes: APPAREL_SIZES, colors: ['Red', 'Black'], blurb: '3-layer waterproof breathable shell with pit zips and helmet-compatible hood.', endStock: 3 },
  { sku: 'AG-DOWN-021', name: 'Alpenglow 800 Down Jacket', brand: 'alpenglow', category: 'jackets', price: 329, cost: 140, discount: 279, popularity: 1.1, sizes: APPAREL_SIZES, colors: ['Black', 'Olive'], blurb: 'RDS-certified 800 fill power down, packs into its own pocket.' },
  { sku: 'NW-WIND-022', name: 'Northwind Packable Windbreaker', brand: 'northwind', category: 'jackets', price: 89, cost: 32, popularity: 1.6, sizes: APPAREL_SIZES, colors: ['Yellow', 'Navy'], blurb: '95 g ripstop wind shell that stuffs into its chest pocket.' },
  { sku: 'UN-COMMUTE-023', name: 'Urban Nomad Commuter Parka', brand: 'urban-nomad', category: 'jackets', price: 249, cost: 101, popularity: 0.7, sizes: APPAREL_SIZES, colors: ['Black'], blurb: 'Insulated city parka with reflective details and a two-way zip.' },
  // Apparel / Pants
  { sku: 'NW-HIKE-030', name: 'Northwind Trail Pants', brand: 'northwind', category: 'pants-shorts', price: 85, cost: 33, popularity: 1.5, sizes: ['30', '32', '34', '36'], colors: ['Khaki', 'Black'], blurb: 'Stretch softshell hiking pants with articulated knees.' },
  { sku: 'NW-SHORT-031', name: 'Northwind Trail Shorts', brand: 'northwind', category: 'pants-shorts', price: 55, cost: 20, discount: 39, popularity: 1.2, sizes: ['30', '32', '34', '36'], colors: ['Olive'], blurb: 'Quick-dry 9" shorts with zip pocket.' },
  { sku: 'UN-CHINO-032', name: 'Urban Nomad Bike Chino', brand: 'urban-nomad', category: 'pants-shorts', price: 110, cost: 44, popularity: 0.6, sizes: ['30', '32', '34', '36'], colors: ['Navy'], blurb: 'Gusseted chino with reflective cuff for the ride to work.' },
  // Footwear
  { sku: 'TF-RUN-040', name: 'Trailforge Swift Trail Runner', brand: 'trailforge', category: 'running-shoes', price: 149, cost: 62, popularity: 2, featured: true, sizes: SHOE_SIZES, colors: ['Blue/Orange'], blurb: 'Lightweight trail runner with 4 mm lugs and a rock plate.' },
  { sku: 'TF-RUN-041', name: 'Trailforge Road Cruiser', brand: 'trailforge', category: 'running-shoes', price: 129, cost: 54, discount: 99, popularity: 1.5, sizes: SHOE_SIZES, colors: ['White/Grey'], blurb: 'Cushioned daily trainer for road miles.' },
  { sku: 'TF-HIKE-042', name: 'Trailforge Ridge Mid GTX', brand: 'trailforge', category: 'hiking-boots', price: 199, cost: 85, popularity: 1.4, sizes: SHOE_SIZES, colors: ['Brown'], blurb: 'Waterproof mid hiking boot with Vibram outsole.' },
  { sku: 'TF-HIKE-043', name: 'Trailforge Alpine Pro Boot', brand: 'trailforge', category: 'hiking-boots', price: 279, cost: 120, popularity: 0.6, sizes: SHOE_SIZES, colors: ['Black/Red'], blurb: 'Crampon-compatible boot for alpine routes.', endStock: 0 },
  { sku: 'UN-SNEAK-044', name: 'Urban Nomad Court Sneaker', brand: 'urban-nomad', category: 'casual-sneakers', price: 95, cost: 38, popularity: 1.8, sizes: SHOE_SIZES, colors: ['White', 'Black'], blurb: 'Minimal leather sneaker with recycled rubber sole.' },
  { sku: 'DW-SLIP-045', name: 'Driftwood Canvas Slip-On', brand: 'driftwood', category: 'casual-sneakers', price: 59, cost: 21, discount: 45, popularity: 1, sizes: SHOE_SIZES, colors: ['Natural'], blurb: 'Organic canvas slip-on for summer days.' },
  // Bags
  { sku: 'UN-PACK-050', name: 'Urban Nomad 22L Commuter Pack', brand: 'urban-nomad', category: 'backpacks', price: 129, cost: 50, popularity: 2.2, featured: true, colors: ['Black', 'Grey'], blurb: 'Laptop backpack with clamshell opening and waterproof base.' },
  { sku: 'NW-DAY-051', name: 'Northwind Daypack 18L', brand: 'northwind', category: 'backpacks', price: 59, cost: 22, popularity: 2.5, colors: ['Teal', 'Black', 'Orange'], blurb: 'Simple, light daypack with hydration sleeve.' },
  { sku: 'BC-TREK-052', name: 'Basecamp Trek 55L Pack', brand: 'basecamp-co', category: 'backpacks', price: 219, cost: 92, popularity: 0.8, colors: ['Green'], blurb: 'Adjustable-torso trekking pack with removable lid.', endStock: 2 },
  { sku: 'NW-DUF-053', name: 'Northwind Expedition Duffel 60L', brand: 'northwind', category: 'duffel-bags', price: 119, cost: 45, popularity: 1, colors: ['Yellow', 'Black'], blurb: 'TPU-coated duffel with backpack straps.' },
  { sku: 'UN-WEEK-054', name: 'Urban Nomad Weekender', brand: 'urban-nomad', category: 'duffel-bags', price: 149, cost: 58, popularity: 0.6, colors: ['Tan'], blurb: 'Waxed canvas weekender with shoe compartment.' },
  // Outdoor gear
  { sku: 'BC-TENT-060', name: 'Basecamp Ultralight 2P Tent', brand: 'basecamp-co', category: 'tents', price: 389, cost: 170, discount: 339, popularity: 0.9, featured: true, colors: ['Green'], blurb: '1.4 kg freestanding two-person tent.' },
  { sku: 'BC-TENT-061', name: 'Basecamp Family 4P Tent', brand: 'basecamp-co', category: 'tents', price: 449, cost: 195, popularity: 0.5, colors: ['Grey/Orange'], blurb: 'Tall family tent with two vestibules.' },
  { sku: 'BC-BAG-062', name: 'Basecamp Down Sleeping Bag -5°C', brand: 'basecamp-co', category: 'sleeping-bags', price: 259, cost: 108, popularity: 0.8, sizes: ['Regular', 'Long'], blurb: 'Three-season down mummy bag with draft collar.' },
  { sku: 'BC-BAG-063', name: 'Basecamp Synthetic Bag +5°C', brand: 'basecamp-co', category: 'sleeping-bags', price: 119, cost: 47, popularity: 1, sizes: ['Regular', 'Long'], blurb: 'Synthetic summer bag that stays warm when damp.' },
  { sku: 'BC-STOVE-064', name: 'Basecamp Titan Stove', brand: 'basecamp-co', category: 'camp-kitchen', price: 69, cost: 26, popularity: 1.3, blurb: 'Compact canister stove with piezo ignition.' },
  { sku: 'BC-COOK-065', name: 'Basecamp Titanium Cook Set', brand: 'basecamp-co', category: 'camp-kitchen', price: 89, cost: 34, popularity: 0.9, blurb: 'Pot, pan and mug that nest together.' },
  { sku: 'BC-MUG-066', name: 'Basecamp Enamel Camp Mug', brand: 'basecamp-co', category: 'camp-kitchen', price: 16, cost: 4, popularity: 2, colors: ['White', 'Blue'], blurb: 'Classic enamel mug, 350 ml.' },
  // Accessories
  { sku: 'SW-BEANIE-070', name: 'Summit Wool Merino Beanie', brand: 'summit-wool', category: 'hats-beanies', price: 35, cost: 11, popularity: 2.5, colors: ['Black', 'Mustard', 'Navy'], blurb: 'Rib-knit merino beanie.' },
  { sku: 'NW-CAP-071', name: 'Northwind Trucker Cap', brand: 'northwind', category: 'hats-beanies', price: 25, cost: 7, discount: 19, popularity: 2, colors: ['Black', 'Olive'], blurb: 'Mesh-back cap with embroidered logo.' },
  { sku: 'AG-SUN-072', name: 'Alpenglow Sun Hat', brand: 'alpenglow', category: 'hats-beanies', price: 39, cost: 13, popularity: 0.7, sizes: ['S/M', 'L/XL'], blurb: 'Wide-brim UPF 50 hat with chin cord.' },
  { sku: 'SW-SOCK-073', name: 'Summit Wool Hiker Socks (2-pack)', brand: 'summit-wool', category: 'socks', price: 28, cost: 8, popularity: 3.5, sizes: ['S', 'M', 'L'], blurb: 'Cushioned merino crew socks with lifetime guarantee.' },
  { sku: 'SW-SOCK-074', name: 'Summit Wool Run Socks (3-pack)', brand: 'summit-wool', category: 'socks', price: 32, cost: 9, popularity: 2.5, sizes: ['S', 'M', 'L'], blurb: 'Light no-show running socks.' },
  { sku: 'HP-BOT-075', name: 'HydroPeak Insulated Bottle 750 ml', brand: 'hydropeak', category: 'bottles-flasks', price: 39, cost: 12, popularity: 3, featured: true, colors: ['Black', 'Glacier', 'Coral'], blurb: 'Keeps drinks cold 24 h, hot 12 h.' },
  { sku: 'HP-BOT-076', name: 'HydroPeak Trail Flask 500 ml', brand: 'hydropeak', category: 'bottles-flasks', price: 22, cost: 6, popularity: 1.5, blurb: 'Soft flask for running vests.' },
  { sku: 'HP-MUG-077', name: 'HydroPeak Travel Mug', brand: 'hydropeak', category: 'bottles-flasks', price: 29, cost: 9, popularity: 1.2, colors: ['Black', 'Stone'], blurb: 'Leak-proof mug that fits car cup holders.', endStock: 4 },
  // Electronics
  { sku: 'LL-HEAD-080', name: 'Lumen Labs Trail 400 Headlamp', brand: 'lumen-labs', category: 'headlamps', price: 49, cost: 18, popularity: 2, blurb: '400 lumen USB-C rechargeable headlamp with red mode.' },
  { sku: 'LL-HEAD-081', name: 'Lumen Labs Summit 900 Headlamp', brand: 'lumen-labs', category: 'headlamps', price: 99, cost: 40, popularity: 0.8, blurb: '900 lumen reactive headlamp for night running.' },
  { sku: 'VX-WATCH-082', name: 'Vertex Pace GPS Watch', brand: 'vertex', category: 'gps-watches', price: 249, cost: 125, popularity: 0.9, featured: true, colors: ['Black', 'White'], blurb: 'Multisport GPS watch with 14-day battery.' },
  { sku: 'VX-WATCH-083', name: 'Vertex Summit Pro', brand: 'vertex', category: 'gps-watches', price: 499, cost: 260, discount: 449, popularity: 0.4, colors: ['Titanium'], blurb: 'Sapphire, solar charging and offline topo maps.' },
  // Catalog edge cases for the admin UI
  { sku: 'LL-BANK-084', name: 'Lumen Labs 10k Power Bank', brand: 'lumen-labs', category: 'power-banks', price: 45, cost: 19, popularity: 0, status: 'DRAFT', availability: 'UNAVAILABLE', blurb: 'Rugged 10,000 mAh power bank. Launching next season.' },
  { sku: 'OF-JACKET-085', name: 'Oldfield Heritage Wax Jacket', brand: 'oldfield', category: 'jackets', price: 229, cost: 98, popularity: 0, status: 'ARCHIVED', availability: 'UNAVAILABLE', sizes: APPAREL_SIZES, blurb: 'Discontinued. Kept for order history.' },
  { sku: 'NW-GIFT-086', name: 'Northwind Gift Card', brand: 'northwind', category: 'accessories', price: 50, cost: 0, popularity: 1, trackInventory: false, blurb: 'Digital gift card delivered by email.' },
  { sku: 'NW-SAMPLE-087', name: 'Northwind Fall Collection Sample', brand: 'northwind', category: 'hoodies-sweatshirts', price: 99, cost: 40, popularity: 0, status: 'DRAFT', blurb: 'Internal sample, not yet priced for retail.' },
];

export const COUPONS = [
  { code: 'WELCOME10', name: 'Welcome 10%', description: '10% off your first order.', type: 'PERCENTAGE', value: 10 },
  { code: 'FREESHIP', name: 'Free shipping', description: 'Free standard shipping, no minimum.', type: 'FREE_SHIPPING', value: 0 },
  { code: 'SAVE20', name: '$20 off $150', description: '$20 off orders over $150.', type: 'FIXED_AMOUNT', value: 20, minimumOrderValue: 150 },
  { code: 'SPRING25', name: 'Spring Sale 25%', description: 'Seasonal sale, 25% off everything.', type: 'PERCENTAGE', value: 25, startsInDays: -270, endsInDays: -240, active: false },
  { code: 'BLACKFRIDAY30', name: 'Black Friday 30%', description: '30% off sitewide for Black Friday weekend.', type: 'PERCENTAGE', value: 30, startsInDays: -19, endsInDays: -15, usageLimit: 500 },
  { code: 'HOLIDAY15', name: 'Holiday 15%', description: '15% off gifts until New Year.', type: 'PERCENTAGE', value: 15, minimumOrderValue: 50, startsInDays: -10, endsInDays: 17 },
  { code: 'VIP50', name: 'VIP $50 off', description: 'Loyalty reward for top customers.', type: 'FIXED_AMOUNT', value: 50, minimumOrderValue: 250, usageLimit: 100 },
  { code: 'NEWYEAR2027', name: 'New Year 20%', description: 'Scheduled for January.', type: 'PERCENTAGE', value: 20, startsInDays: 17, endsInDays: 31 },
] as const;

/** Home-screen banners in the mobile app. Day offsets are relative to seeding time. */
export const PROMOTIONS = [
  {
    slug: 'holiday-gifts',
    badge: 'Holiday sale',
    title: '15% off holiday gifts',
    subtitle: 'On orders over $50, until New Year.',
    ctaLabel: 'Shop gifts',
    translations: {
      sq: { badge: 'Ofertë festash', title: '15% zbritje për dhuratat', subtitle: 'Për porosi mbi $50, deri në Vitin e Ri.', ctaLabel: 'Bli dhurata' },
      sr: { badge: 'Praznična akcija', title: '15% popusta na poklone', subtitle: 'Za porudžbine preko $50, do Nove godine.', ctaLabel: 'Kupi poklone' },
    },
    theme: 'holiday',
    couponCode: 'HOLIDAY15',
    linkType: 'FEATURED',
    startsInDays: -10,
    endsInDays: 17,
  },
  {
    slug: 'winter-camp',
    badge: 'Season picks',
    title: 'Winter camp, sorted',
    subtitle: 'Tents and sleeping bags rated for the cold.',
    ctaLabel: 'Explore gear',
    translations: {
      sq: { badge: 'Zgjedhjet e sezonit', title: 'Kampi dimëror, gati', subtitle: 'Tenda dhe çanta gjumi për të ftohtin.', ctaLabel: 'Eksploro pajisjet' },
      sr: { badge: 'Izbor sezone', title: 'Zimsko kampovanje, rešeno', subtitle: 'Šatori i vreće za spavanje za hladne noći.', ctaLabel: 'Istraži opremu' },
    },
    theme: 'night',
    imageSeed: 'winter-camp',
    linkType: 'CATEGORY',
    linkValue: 'outdoor-gear',
  },
  {
    slug: 'gps-giveaway',
    badge: 'Giveaway',
    title: 'Win a GPS watch',
    subtitle: 'Every order this month enters the draw.',
    ctaLabel: 'See watches',
    translations: {
      sq: { badge: 'Dhuratë', title: 'Fito një orë GPS', subtitle: 'Çdo porosi këtë muaj hyn në short.', ctaLabel: 'Shih orët' },
      sr: { badge: 'Nagradna igra', title: 'Osvoji GPS sat', subtitle: 'Svaka porudžbina ovog meseca učestvuje u izvlačenju.', ctaLabel: 'Pogledaj satove' },
    },
    theme: 'gold',
    linkType: 'CATEGORY',
    linkValue: 'gps-watches',
    endsInDays: 16,
  },
  {
    slug: 'free-shipping',
    badge: 'Free shipping',
    title: 'Free shipping, no minimum',
    subtitle: 'Use the code at checkout.',
    ctaLabel: 'Start shopping',
    translations: {
      sq: { badge: 'Transport falas', title: 'Transport falas, pa minimum', subtitle: 'Përdor kodin në pagesë.', ctaLabel: 'Fillo blerjet' },
      sr: { badge: 'Besplatna dostava', title: 'Besplatna dostava, bez minimuma', subtitle: 'Iskoristi kod pri plaćanju.', ctaLabel: 'Počni kupovinu' },
    },
    theme: 'teal',
    couponCode: 'FREESHIP',
    linkType: 'SEARCH',
  },
  {
    slug: 'welcome',
    badge: 'New here?',
    title: '10% off your first order',
    subtitle: 'A little welcome from us.',
    ctaLabel: 'Browse new arrivals',
    translations: {
      sq: { badge: 'I ri këtu?', title: '10% zbritje në porosinë e parë', subtitle: 'Një mirëseardhje e vogël nga ne.', ctaLabel: 'Shih të rejat' },
      sr: { badge: 'Novi ste ovde?', title: '10% popusta na prvu porudžbinu', subtitle: 'Mala dobrodošlica od nas.', ctaLabel: 'Pogledaj novitete' },
    },
    theme: 'plum',
    couponCode: 'WELCOME10',
    linkType: 'SEARCH',
  },
  {
    // Scheduled: appears automatically when the New Year coupon starts.
    slug: 'new-year',
    badge: 'New Year',
    title: '20% off to start the year',
    subtitle: 'Fresh gear for fresh trails.',
    ctaLabel: 'Shop the sale',
    translations: {
      sq: { badge: 'Viti i Ri', title: '20% zbritje për fillim viti', subtitle: 'Pajisje të reja për shtigje të reja.', ctaLabel: 'Bli në zbritje' },
      sr: { badge: 'Nova godina', title: '20% popusta za početak godine', subtitle: 'Nova oprema za nove staze.', ctaLabel: 'Kupi na akciji' },
    },
    theme: 'night',
    couponCode: 'NEWYEAR2027',
    linkType: 'SEARCH',
    startsInDays: 17,
    endsInDays: 31,
  },
] as const;

export const TAX_RULES = [
  { code: 'VAT20', name: 'VAT 20%', rate: 20, country: 'HU', region: 'HU' },
  { code: 'HU-VAT27', name: 'Hungary standard VAT', rate: 27, country: 'HU', region: null },
  { code: 'AT-VAT20', name: 'Austria standard VAT', rate: 20, country: 'AT', region: null },
  { code: 'DE-VAT19', name: 'Germany standard VAT', rate: 19, country: 'DE', region: null },
  { code: 'CZ-VAT21', name: 'Czechia standard VAT', rate: 21, country: 'CZ', region: null },
  { code: 'HU-VAT5', name: 'Hungary reduced VAT (books)', rate: 5, country: 'HU', region: null, active: false },
] as const;

export const SHIPPING_METHODS = [
  { code: 'STANDARD', name: 'Standard Shipping', baseRate: 5, estimatedDays: '3-5', description: 'Tracked parcel.', rules: { freeShippingThreshold: 100 } },
  { code: 'EXPRESS', name: 'Express Shipping', baseRate: 15, estimatedDays: '1-2', description: 'Priority courier.', rules: {} },
  { code: 'NEXT_DAY', name: 'Next Day Delivery', baseRate: 25, estimatedDays: '1', description: 'Order before 2pm, Budapest & Vienna only.', rules: { cutoff: '14:00', regions: ['Budapest', 'Wien'] } },
  { code: 'PICKUP', name: 'Store Pickup', baseRate: 0, estimatedDays: '0-1', description: 'Collect from the Budapest warehouse counter.', rules: {} },
  { code: 'INTL', name: 'International Economy', baseRate: 29, estimatedDays: '7-14', description: 'Paused while carrier contract is renegotiated.', rules: {}, active: false },
] as const;

export const PAYMENT_METHODS = [
  { code: 'CARD', name: 'Credit Card', provider: 'stripe', description: 'Visa, Mastercard, Amex.' },
  { code: 'PAYPAL', name: 'PayPal', provider: 'paypal', description: 'Pay with your PayPal balance or linked card.' },
  { code: 'APPLE_PAY', name: 'Apple Pay', provider: 'stripe', description: 'One-tap payment on iOS.' },
  { code: 'GOOGLE_PAY', name: 'Google Pay', provider: 'stripe', description: 'One-tap payment on Android.' },
  { code: 'COD', name: 'Cash on Delivery', provider: 'manual', description: 'Pay the courier on delivery. HU only.' },
  { code: 'BANK', name: 'Bank Transfer', provider: 'manual', description: 'Order ships once payment clears.', active: false },
] as const;

export const FIRST_NAMES = [
  'Ádám', 'Bence', 'Csilla', 'Dóra', 'Emma', 'Ferenc', 'Gábor', 'Hanna', 'István', 'Jázmin',
  'Kata', 'László', 'Márk', 'Nóra', 'Olivér', 'Petra', 'Réka', 'Sára', 'Tamás', 'Viktória',
  'Lukas', 'Felix', 'Leonie', 'Mia', 'Jonas', 'Elias', 'Lea', 'Paul', 'Marie', 'Noah',
  'Jakub', 'Tereza', 'Ondřej', 'Eliška', 'James', 'Olivia', 'Liam', 'Ava', 'Ethan', 'Chloe',
];

export const LAST_NAMES = [
  'Nagy', 'Kovács', 'Tóth', 'Szabó', 'Horváth', 'Varga', 'Kiss', 'Molnár', 'Németh', 'Farkas',
  'Balogh', 'Papp', 'Takács', 'Juhász', 'Lakatos', 'Müller', 'Schmidt', 'Gruber', 'Huber', 'Wagner',
  'Bauer', 'Fischer', 'Novák', 'Svoboda', 'Dvořák', 'Smith', 'Brown', 'Taylor', 'Wilson', 'Clarke',
];

export const CITIES = [
  { city: 'Budapest', country: 'HU', region: 'Budapest', postal: ['1051', '1061', '1072', '1114', '1137', '1146'], streets: ['Andrássy út', 'Váci utca', 'Bartók Béla út', 'Szent István körút', 'Király utca'], phone: '+36 30' , weight: 8 },
  { city: 'Debrecen', country: 'HU', region: 'Hajdú-Bihar', postal: ['4024', '4025', '4032'], streets: ['Piac utca', 'Kossuth utca', 'Egyetem tér'], phone: '+36 20', weight: 2 },
  { city: 'Szeged', country: 'HU', region: 'Csongrád-Csanád', postal: ['6720', '6722'], streets: ['Kárász utca', 'Tisza Lajos körút'], phone: '+36 70', weight: 1.5 },
  { city: 'Győr', country: 'HU', region: 'Győr-Moson-Sopron', postal: ['9021', '9022'], streets: ['Baross Gábor út', 'Széchenyi tér'], phone: '+36 30', weight: 1 },
  { city: 'Wien', country: 'AT', region: 'Wien', postal: ['1010', '1060', '1070', '1090'], streets: ['Mariahilfer Straße', 'Kärntner Straße', 'Neubaugasse'], phone: '+43 660', weight: 4 },
  { city: 'Graz', country: 'AT', region: 'Steiermark', postal: ['8010', '8020'], streets: ['Herrengasse', 'Annenstraße'], phone: '+43 664', weight: 1 },
  { city: 'München', country: 'DE', region: 'Bayern', postal: ['80331', '80469', '80799'], streets: ['Leopoldstraße', 'Sendlinger Straße'], phone: '+49 151', weight: 2 },
  { city: 'Berlin', country: 'DE', region: 'Berlin', postal: ['10115', '10245', '10999'], streets: ['Torstraße', 'Oranienstraße', 'Kastanienallee'], phone: '+49 160', weight: 2 },
  { city: 'Praha', country: 'CZ', region: 'Praha', postal: ['110 00', '120 00'], streets: ['Vinohradská', 'Národní'], phone: '+420 601', weight: 1.5 },
  { city: 'Bratislava', country: 'SK', region: 'Bratislava', postal: ['811 01', '821 08'], streets: ['Obchodná', 'Ružinovská'], phone: '+421 905', weight: 1 },
];

export const REVIEW_TEMPLATES: Record<number, Array<{ title: string; content: string }>> = {
  5: [
    { title: 'Exactly what I wanted', content: 'Quality is excellent and it arrived two days after ordering. Would buy again.' },
    { title: 'Best purchase this year', content: 'Used it every weekend since it arrived. Holding up perfectly.' },
    { title: 'Great fit', content: 'True to size and very comfortable. The colour matches the photos.' },
    { title: 'Worth every cent', content: 'Pricier than the competition but the build quality shows.' },
    { title: 'Love it', content: 'Bought one for my partner too. Fast shipping from the Budapest warehouse.' },
  ],
  4: [
    { title: 'Very good', content: 'Solid product. Packaging could be less wasteful but otherwise happy.' },
    { title: 'Nice, runs a bit small', content: 'Good quality but I would size up next time.' },
    { title: 'Does the job', content: 'Works as described. Took a week to arrive in Vienna.' },
    { title: 'Happy overall', content: 'Comfortable and well made. Wish there were more colours.' },
  ],
  3: [
    { title: 'Okay', content: 'Average quality for the price. Nothing special.' },
    { title: 'Mixed feelings', content: 'Looks great but the zip feels cheap.' },
  ],
  2: [
    { title: 'Disappointed', content: 'Stitching came loose after a month of use.' },
    { title: 'Not as pictured', content: 'Colour is much darker than on the website.' },
  ],
  1: [
    { title: 'Returned it', content: 'Arrived damaged and support took a week to answer.' },
    { title: 'Poor quality', content: 'Fell apart on the second hike. Requested a refund.' },
  ],
};

export const SPAM_REVIEWS = [
  { title: 'CHEAP WATCHES!!!', content: 'Visit my site for discount replicas, best prices guaranteed.' },
  { title: 'asdf', content: 'test test test' },
];

export const ORDER_NOTES = [
  'Please leave the parcel with the concierge.',
  'Gift, please do not include the invoice.',
  'Call before delivery, doorbell is broken.',
  'Deliver after 5pm if possible.',
  'Can you gift wrap this?',
];

export const INTERNAL_NOTES = [
  'Customer called to confirm the address.',
  'Split shipment approved by manager.',
  'Flagged for fraud review, cleared.',
  'Replacement for damaged item in previous order.',
  'VIP customer, add a handwritten note.',
];
