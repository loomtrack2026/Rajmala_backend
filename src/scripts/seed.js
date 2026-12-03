'use strict';
/** Idempotent seed data (port of `manage.py seed`). Safe to run repeatedly. */
const M = require('../models');
const { connect, disconnect } = require('../db');
const { ROLE_ADMIN } = require('../lib/permissions');
const { slugify } = require('../lib/text');

const IMG = {
  solar: 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=1400&q=85',
  solar_roof: 'https://images.unsplash.com/photo-1655300256335-beef51a914fe?w=1400&q=85',
  solar_field: 'https://images.unsplash.com/photo-1497440001374-f26997328c1b?w=1400&q=85',
  cctv: 'https://images.unsplash.com/photo-1557324232-b8917d3c3dcb?w=1400&q=85',
  security: 'https://images.unsplash.com/photo-1516321318423-f06f85e504b3?w=1400&q=85',
  office: 'https://images.unsplash.com/photo-1497366811353-6870744d04b2?w=1400&q=85',
  network: 'https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=1400&q=85',
  router: 'https://images.unsplash.com/photo-1544197150-b99a580bb7a8?w=1400&q=85',
  water: 'https://images.unsplash.com/photo-1628595351029-c2bf17511435?w=1400&q=85',
  pump: 'https://images.unsplash.com/photo-1581092160562-40aa08e78837?w=1400&q=85',
  ups: 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?w=1400&q=85',
  computer: 'https://images.unsplash.com/photo-1587831990711-23ca6441447b?w=1400&q=85',
  laptop: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=1400&q=85',
  team: 'https://images.unsplash.com/photo-1521737711867-e3b97375f902?w=1400&q=85',
  home: 'https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?w=1400&q=85',
  building: 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?w=1400&q=85',
  doorbell: 'https://images.unsplash.com/photo-1558002038-1055907df827?w=1400&q=85',
  attendance: 'https://images.unsplash.com/photo-1553877522-43269d4ea984?w=1400&q=85',
};

/** Django get_or_create: look up by `where`; create with where + defaults when missing. */
async function getOrCreate(Model, where, defaults = {}) {
  const found = await Model.findOne(where);
  if (found) return [found, false];
  return [await Model.create({ ...where, ...defaults }), true];
}

async function main() {
  await connect();

  const adminUser = await M.AuthUser.findOne({ username: 'admin' });
  if (adminUser && !adminUser.is_superuser && !adminUser.roles.includes(ROLE_ADMIN)) {
    adminUser.roles = [...adminUser.roles, ROLE_ADMIN];
    await adminUser.save();
  }

  const settings = await M.SiteSettings.load();
  settings.set({
    company_name: 'Rajmala Infotech',
    tagline: 'Smart Solutions for Every Home & Business',
    description: 'Integrated solar energy, security, power backup, water and networking solutions for homes, offices and businesses.',
    phone: '+91 90000 00000',
    whatsapp: '919000000000',
    email: 'info@rajmalainfotech.com',
    address: 'India',
    working_hours: 'Mon - Sat, 9:00 AM - 7:00 PM',
    banner_image: IMG.solar_roof,
    about_image: IMG.team,
    footer_text: 'Your trusted partner for integrated home, office and technology solutions.',
    seo_title: 'Rajmala Infotech | Solar, Security, Power & Networking Solutions',
    seo_description: 'Premium solar, CCTV, UPS, RO, door security, networking and computer solutions for homes and businesses.',
  });
  await settings.save();

  const catalog = {
    'Solar Energy': ['Residential Solar', 'Commercial Solar', 'On-Grid Solar', 'Off-Grid Solar', 'Hybrid Solar', 'Solar Panels', 'Solar Inverters', 'Solar Batteries', 'Solar Water Heaters', 'Solar Street Lights', 'Solar Installation', 'Solar Maintenance'],
    'UPS and Power Solutions': ['Home UPS', 'Office UPS', 'Commercial UPS', 'Industrial UPS', 'UPS Batteries', 'Power Backup Solutions', 'Battery Replacement', 'UPS Installation', 'UPS Maintenance'],
    'CCTV and Security': ['Single CCTV Camera', 'Multiple CCTV Camera Packages', 'Indoor CCTV', 'Outdoor CCTV', 'IP Cameras', 'Wi-Fi Cameras', 'DVR', 'NVR', 'Door CCTV', 'Video Surveillance', 'Remote Monitoring', 'Security Camera Installation'],
    'Water Solutions': ['Domestic RO', 'Commercial RO', 'Industrial RO', 'Water Purification Systems', 'Water Filters', 'Pressure Pumps', 'Booster Pumps', 'Water Pump Installation', 'Water System Maintenance'],
    'Door Bell and Door Security': ['Wired Door Bell', 'Wireless Door Bell', 'Smart Door Bell', 'Video Door Bell', 'Door Camera', 'Smart Door Security'],
    'Office Solutions': ['Office UPS', 'Office Power Backup', 'Biometric Attendance', 'Fingerprint Attendance', 'Face Recognition Attendance', 'Office Security Systems', 'Access Control Systems', 'Office Equipment Installation'],
    'Computer Solutions': ['Computer Assembly', 'Custom PC Assembly', 'Office Computer Systems', 'Desktop Systems', 'Hardware Upgrades', 'Computer Maintenance', 'Troubleshooting'],
    'Networking Solutions': ['LAN Installation', 'Network Cabling', 'Router Installation', 'Wi-Fi Installation', 'Office Networking', 'Network Monitoring', 'Network Troubleshooting', 'Network Maintenance', 'Network Expansion', 'Network Security Solutions'],
  };
  const icons = {
    'Solar Energy': 'Sun', 'UPS and Power Solutions': 'BatteryCharging', 'CCTV and Security': 'ShieldCheck',
    'Water Solutions': 'Droplets', 'Door Bell and Door Security': 'Bell', 'Office Solutions': 'Building2',
    'Computer Solutions': 'Monitor', 'Networking Solutions': 'Network',
  };
  const categoryImages = {
    'Solar Energy': IMG.solar, 'UPS and Power Solutions': IMG.ups, 'CCTV and Security': IMG.cctv,
    'Water Solutions': IMG.water, 'Door Bell and Door Security': IMG.doorbell, 'Office Solutions': IMG.office,
    'Computer Solutions': IMG.computer, 'Networking Solutions': IMG.network,
  };

  const categories = {};
  let order = 0;
  for (const [parentName, children] of Object.entries(catalog)) {
    const [parent] = await getOrCreate(M.Category, { kind: 'product', name: parentName }, {
      slug: slugify(parentName), sort_order: order, icon: icons[parentName], image: categoryImages[parentName],
      is_featured: true, description: `Professional ${parentName.toLowerCase()} products and installation services.`,
    });
    categories[parentName] = parent;
    order += 1;
    for (const child of children) {
      await getOrCreate(M.Category, { kind: 'product', name: child, parent_id: parent.id }, {
        slug: slugify(`${parentName}-${child}`).slice(0, 140), sort_order: 0,
      });
    }
  }

  for (const name of ['Solar Installation', 'CCTV Installation', 'Power Backup', 'Water Purification', 'Pump Installation', 'Door Security', 'Office Security', 'Networking']) {
    await getOrCreate(M.Category, { kind: 'service', name }, { slug: `service-${slugify(name)}` });
  }
  const projectCategories = {};
  for (const name of ['Solar Projects', 'CCTV Projects', 'UPS Projects', 'RO Projects', 'Pump Projects', 'Door Bell Projects', 'Office Projects', 'Networking Projects', 'Computer Projects', 'Other Projects']) {
    [projectCategories[name]] = await getOrCreate(M.Category, { kind: 'project', name }, { slug: `project-${slugify(name)}` });
  }

  const brands = {};
  for (const name of ['Tata Power Solar', 'Waaree', 'Luminous', 'Hikvision', 'CP Plus', 'Eureka Forbes', 'Kent', 'D-Link', 'TP-Link']) {
    [brands[name]] = await getOrCreate(M.Brand, { name }, { slug: slugify(name) });
  }

  // [name, category, subcategory, brand, model, price_type, price, discount, image, features]
  const products = [
    ['Residential Solar Rooftop System', 'Solar Energy', 'Solar Panels', 'Tata Power Solar', 'TP-550M', 'starting', 45000, null, IMG.solar, ['550W mono PERC panels', 'Weatherproof mounting structure', 'Net-metering support']],
    ['Commercial Solar Power Plant', 'Solar Energy', 'Commercial Solar', 'Waaree', 'COMM-100KW', 'quote', null, null, IMG.solar_field, ['100 kWp capacity', 'On-grid with net metering', 'Annual performance report']],
    ['Solar Inverter 5 kW', 'Solar Energy', 'Solar Inverters', 'Waaree', 'INV-5K', 'fixed', 18500, 15900, IMG.solar, ['Pure sine wave output', 'LCD display', '5-year warranty']],
    ['Solar Battery 150 Ah', 'Solar Energy', 'Solar Batteries', 'Luminous', 'SB-150', 'fixed', 17500, 14900, IMG.ups, ['Deep cycle tubular', '150 Ah capacity', 'Low maintenance']],
    ['Solar Street Light 12W', 'Solar Energy', 'Solar Street Lights', 'Tata Power Solar', 'SSL-12', 'fixed', 3200, null, IMG.solar_roof, ['Automatic dusk-to-dawn', 'Lithium battery', 'IP65 rated']],
    ['Home UPS 800 VA', 'UPS and Power Solutions', 'Home UPS', 'Luminous', 'UPS-800', 'fixed', 6500, 5490, IMG.ups, ['800 VA output', 'Silent operation', '2-year warranty']],
    ['Industrial Online UPS 10 kVA', 'UPS and Power Solutions', 'Industrial UPS', 'Luminous', 'UPS-10K', 'quote', null, null, IMG.ups, ['True double conversion', 'Zero transfer time', 'Scalable runtime']],
    ['UPS Battery Replacement', 'UPS and Power Solutions', 'Battery Replacement', 'Luminous', 'BAT-SERVICE', 'starting', 4500, null, IMG.ups, ['Free health check', 'Old battery buyback', 'On-site replacement']],
    ['4 Camera CCTV Combo Kit', 'CCTV and Security', 'Multiple CCTV Camera Packages', 'Hikvision', 'KIT-4CAM', 'fixed', 15900, 13900, IMG.cctv, ['4 full HD cameras', '8-channel DVR', '1 TB surveillance HDD']],
    ['2 MP IP Bullet Camera', 'CCTV and Security', 'IP Cameras', 'CP Plus', 'IP-2MP-B', 'fixed', 2450, null, IMG.cctv, ['2 MP resolution', 'Night vision 30 m', 'Weatherproof IP67']],
    ['Wi-Fi Video Door Bell', 'Door Bell and Door Security', 'Video Door Bell', 'CP Plus', 'VDB-WIFI', 'fixed', 6800, 5990, IMG.doorbell, ['1080p video', 'Two-way audio', 'Mobile app alerts']],
    ['Domestic RO Purifier', 'Water Solutions', 'Domestic RO', 'Kent', 'RO-DOM', 'fixed', 11500, 9900, IMG.water, ['RO + UV + TDS control', '8 L storage', 'Wall mountable']],
    ['Commercial RO System 50 LPH', 'Water Solutions', 'Commercial RO', 'Eureka Forbes', 'RO-50LPH', 'quote', null, null, IMG.water, ['50 litres/hour', 'Stainless steel body', 'Automatic shutdown']],
    ['Booster Pump for Home', 'Water Solutions', 'Booster Pumps', 'Kent', 'BP-1HP', 'starting', 7200, null, IMG.pump, ['1 HP motor', 'Automatic pressure control', 'Low noise']],
    ['Biometric Attendance System', 'Office Solutions', 'Biometric Attendance', 'CP Plus', 'BIO-ATT', 'fixed', 8900, 7900, IMG.attendance, ['Fingerprint + card', 'Cloud reports', '1000 users']],
    ['Office Wi-Fi Networking Setup', 'Networking Solutions', 'Office Networking', 'D-Link', 'NET-OFFICE', 'starting', 12000, null, IMG.network, ['Managed access points', 'Structured cabling', 'Site survey included']],
    ['Custom Desktop PC Assembly', 'Computer Solutions', 'Custom PC Assembly', 'D-Link', 'PC-CUSTOM', 'range', null, null, IMG.computer, ['Configured to your budget', 'Genuine components', '3-year service support']],
    ['Gigabit Router Installation', 'Networking Solutions', 'Router Installation', 'TP-Link', 'RTR-GIG', 'fixed', 4200, 3690, IMG.router, ['Gigabit dual-band', 'Guest network', 'Professional configuration']],
  ];
  for (const [idx, [name, cat, sub, brand, model, priceType, price, discount, image, features]] of products.entries()) {
    const subRow = await M.Category.findOne({ name: sub, parent_id: categories[cat].id }).sort({ sort_order: 1, name: 1 });
    const [product, created] = await getOrCreate(M.Product, { slug: slugify(name) }, {
      name, category_id: categories[cat].id, subcategory_id: subRow ? subRow.id : null,
      brand_id: brands[brand] ? brands[brand].id : null, model_number: model,
      short_description: `Reliable ${name.toLowerCase()} with professional installation support.`,
      description: `${name} is designed for dependable everyday performance. Our team handles site assessment, installation, testing and after-sales support.`,
      price_type: priceType,
      price: price || null,
      discount_price: discount || null,
      specifications: [
        { label: 'Model', value: model }, { label: 'Application', value: cat },
        { label: 'Support', value: 'Installation + after-sales service' },
      ],
      features,
      benefits: ['Certified installation', 'Genuine products', 'Service support'],
      installation_info: 'Site inspection followed by professional installation and testing.',
      warranty: 'Manufacturer warranty applies; duration varies by product.',
      is_featured: idx < 8,
      status: 'published',
    });
    if (created) await M.ProductImage.create({ product_id: product.id, image_url: image, alt_text: name, position: 0 });
  }

  for (const count of [1, 2, 4, 6, 8, 16]) {
    await getOrCreate(M.CctvPackage, { slug: `${count}-camera-cctv-package` }, {
      name: `${count} Camera CCTV Package`,
      camera_count: count,
      camera_types: ['Indoor', 'Outdoor'],
      camera_models: ['2 MP HD bullet', '2 MP dome'],
      recorder: `${Math.max(4, count)}-channel DVR`,
      storage: count <= 8 ? '1 TB surveillance HDD' : '2 TB surveillance HDD',
      cable: 'Coaxial + power cable, included as per site measurement',
      installation_details: 'Site survey, mounting, cabling, DVR configuration and mobile app setup.',
      images: [IMG.cctv],
      price_type: 'starting',
      price: 5500 + count * 2900,
      warranty: 'Manufacturer warranty on cameras and recorder.',
      specifications: [
        { label: 'Cameras', value: String(count) },
        { label: 'Recording', value: '24x7 with motion detection' },
        { label: 'Remote view', value: 'Mobile app supported' },
      ],
      description: `Complete ${count}-camera surveillance package with installation.`,
      is_active: true,
    });
  }

  const services = [
    ['Residential Solar Installation', IMG.solar_roof, 'End-to-end rooftop solar installation for homes.'],
    ['Commercial Solar EPC', IMG.solar_field, 'Design, supply, installation and commissioning for businesses.'],
    ['CCTV Installation & AMC', IMG.cctv, 'Surveillance setup, maintenance and annual service contracts.'],
    ['Power Backup Solutions', IMG.ups, 'UPS, inverter and battery solutions for uninterrupted power.'],
    ['RO Water Purification', IMG.water, 'Domestic and commercial water purification installations.'],
    ['Water Pump Installation', IMG.pump, 'Booster and pressure pump supply with expert fitting.'],
    ['Biometric Attendance Systems', IMG.attendance, 'Attendance and access control for modern offices.'],
    ['Office Networking', IMG.network, 'LAN, Wi-Fi, cabling and network security for offices.'],
    ['Computer Assembly & Service', IMG.computer, 'Custom builds, upgrades and reliable troubleshooting.'],
    ['Video Door Bell & Door Security', IMG.doorbell, 'Smart door security with video and mobile alerts.'],
  ];
  for (const [name, image, desc] of services) {
    const [service, created] = await getOrCreate(M.Service, { slug: slugify(name) }, {
      name, banner_image: image, short_description: desc,
      description: `${desc} Our certified technicians ensure clean, safe and tested installation.`,
      benefits: ['Experienced technicians', 'Genuine components', 'Transparent pricing', 'After-sales support'],
      installation_process: [
        { step: 'Enquiry', detail: 'Share your requirement and site details.' },
        { step: 'Site inspection', detail: 'Our team evaluates the site and recommends a solution.' },
        { step: 'Quotation', detail: 'You receive a clear, itemised quotation.' },
        { step: 'Installation', detail: 'Certified installation with testing and handover.' },
      ],
      locations: ['Residential', 'Commercial', 'Industrial'],
      status: 'published', is_featured: true,
    });
    if (created) await M.ServiceImage.create({ service_id: service.id, image_url: image, alt_text: name, position: 0 });
  }

  const projects = [
    ['10 kW Rooftop Solar Installation', 'Solar Projects', 'Coimbatore', IMG.solar_roof],
    ['16-Camera CCTV Surveillance for Warehouse', 'CCTV Projects', 'Tiruppur', IMG.cctv],
    ['10 kVA Online UPS for Office', 'UPS Projects', 'Coimbatore', IMG.ups],
    ['Commercial RO Plant for Factory', 'RO Projects', 'Erode', IMG.water],
    ['Booster Pump Installation in Apartment', 'Pump Projects', 'Salem', IMG.pump],
    ['Video Door Bell for Gated Home', 'Door Bell Projects', 'Coimbatore', IMG.doorbell],
    ['Biometric Attendance for 60 Employees', 'Office Projects', 'Tiruppur', IMG.attendance],
    ['Structured LAN Networking for Office', 'Networking Projects', 'Coimbatore', IMG.network],
    ['20 Custom Workstations Assembly', 'Computer Projects', 'Bengaluru', IMG.computer],
    ['Solar Street Lighting for Community', 'Other Projects', 'Salem', IMG.solar],
  ];
  for (const [name, cat, location, image] of projects) {
    const [project, created] = await getOrCreate(M.Project, { slug: slugify(name) }, {
      title: name, category_id: projectCategories[cat].id, location,
      description: `Successfully completed ${name.toLowerCase()} with on-time delivery and tested performance.`,
      highlights: ['Site survey completed', 'Certified installation', 'Quality checked before handover'],
      products_used: 'Genuine branded products supplied and installed by our team.',
      is_featured: true, status: 'published',
    });
    if (created) await M.ProjectImage.create({ project_id: project.id, image_url: image, alt_text: name, position: 0 });
  }

  await getOrCreate(M.SolarScheme, { slug: 'pm-surya-ghar-muft-bijli-yojana' }, {
    name: 'PM Surya Ghar: Muft Bijli Yojana',
    short_description: 'Explore government-supported rooftop solar opportunities for your home.',
    description: 'Informational summary of the Government of India rooftop solar initiative. Eligibility, subsidy amounts, approval and disbursement are determined by the applicable government scheme and official processes only.',
    eligibility: 'Generally aimed at residential rooftop solar consumers with a valid electricity connection. Check the official portal for current criteria.',
    subsidy_details: 'Subsidy availability and amounts are subject to the scheme guidelines in force at the time of application. We do not guarantee approval or payment.',
    documents: ['Identity proof', 'Address proof', 'Electricity bill', 'Bank details', 'Rooftop ownership proof / NOC'],
    application_process: [
      { step: 'Register', detail: 'Create an account on the official government solar portal.' },
      { step: 'Apply', detail: 'Submit the required details and documents online.' },
      { step: 'Site assessment', detail: 'An authorised vendor assesses the rooftop and prepares a proposal.' },
      { step: 'Installation', detail: 'Install after approvals and complete the inspection process.' },
    ],
    important_notes: 'This page is general information, not financial or legal advice. Government schemes, subsidy amounts and processes can change. Always confirm current details with official government sources before making a decision.',
    announcement: 'Ask us for a free solar consultation and site inspection.',
    image: IMG.solar, status: 'published', is_active: true,
  });

  const faqs = [
    ['Do you provide installation along with products?', 'Yes. We provide professional installation and testing for all our major product categories.', 'general'],
    ['Can I get a quotation before placing an order?', 'Absolutely. Use the Request Quote form or WhatsApp us with your requirement and we will share an itemised quotation.', 'general'],
    ['Which areas do you serve?', 'We serve homes, offices and businesses across the region. Share your location in the enquiry form and our team will confirm availability.', 'general'],
    ['Do you offer annual maintenance?', 'Yes, AMC plans are available for CCTV, UPS, RO and networking systems.', 'general'],
    ['Is subsidy guaranteed for solar installation?', 'No. Eligibility, approval and subsidy disbursement depend on the applicable government scheme and official processes. We only provide guidance and installation support.', 'solar'],
    ['How long does a rooftop solar installation take?', 'Timelines depend on site conditions, approvals and the system size. We share a schedule after the site inspection.', 'solar'],
    ['Can I monitor CCTV cameras on my phone?', 'Yes, most of our camera systems support secure mobile app monitoring after installation.', 'cctv'],
    ['How many cameras do I need for my office?', 'It depends on the area and coverage required. Our team can recommend a package after a site visit.', 'cctv'],
  ];
  for (const [question, answer, category] of faqs) await getOrCreate(M.FAQ, { question }, { answer, category });

  for (const [name, role, location, quote] of [
    ['Ravi Kumar', 'Homeowner', 'Coimbatore', 'The rooftop solar team was professional and finished the work on schedule.'],
    ['Senthil Raj', 'Business Owner', 'Tiruppur', 'Our office CCTV and networking setup was completed neatly and works without issues.'],
    ['Priya M', 'Household', 'Salem', 'The RO purifier installation was quick and the water quality is much better.'],
    ['Arun Dev', 'Facility Manager', 'Coimbatore', 'UPS and battery replacement support was prompt and fairly priced.'],
    ['Karthik S', 'IT Head', 'Bengaluru', 'They assembled our workstations and set up the LAN efficiently.'],
  ]) await getOrCreate(M.Testimonial, { name }, { role, location, quote, rating: 5 });

  await getOrCreate(M.Offer, { title: 'Free Solar Site Inspection' }, {
    description: 'Book a consultation and get a rooftop assessment for your solar requirement.', badge: 'Limited period', is_active: true,
  });
  await getOrCreate(M.Offer, { title: 'CCTV Package Offer' }, {
    description: 'Complete multi-camera surveillance packages with installation support.', badge: 'Best value', is_active: true,
  });

  console.log('Seed completed. Content is editable from the admin panel.');
  await disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });
