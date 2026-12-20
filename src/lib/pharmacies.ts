export interface PharmacyPartner {
  id: 'apollo' | 'onemg' | 'pharmeasy' | 'netmeds';
  name: string;
  tagline: string;
  deliveryWindow: string;
  coverageNote: string;
  buildUrl: (medicineName: string) => string;
}

export const PHARMACY_PARTNERS: PharmacyPartner[] = [
  {
    id: 'apollo',
    name: 'Apollo Pharmacy',
    tagline: 'Trusted nationwide pharmacy network',
    deliveryWindow: 'Express 2–4 hr delivery in metro areas',
    coverageNote: 'Verified batch tracking & pharmacist consult',
    buildUrl: (medicineName: string) =>
      `https://www.apollopharmacy.in/search-medicines/${encodeURIComponent(medicineName.trim())}`,
  },
  {
    id: 'onemg',
    name: 'Tata 1mg',
    tagline: 'Transparent generics & lab diagnostics',
    deliveryWindow: 'Same-day / Next-day standard shipping',
    coverageNote: 'Substitute comparison & interaction guide',
    buildUrl: (medicineName: string) =>
      `https://www.1mg.com/search/all?name=${encodeURIComponent(medicineName.trim())}`,
  },
  {
    id: 'pharmeasy',
    name: 'PharmEasy',
    tagline: 'Affordable refills with doorstep pickup',
    deliveryWindow: '24–48 hr scheduled delivery',
    coverageNote: 'Subscription refill discounts available',
    buildUrl: (medicineName: string) =>
      `https://pharmeasy.in/search/all?name=${encodeURIComponent(medicineName.trim())}`,
  },
  {
    id: 'netmeds',
    name: 'Netmeds',
    tagline: 'Wide chronic-care & specialty inventory',
    deliveryWindow: '1–3 business days pan-India',
    coverageNote: 'Cold-chain & chronic refill packs',
    buildUrl: (medicineName: string) =>
      `https://www.netmeds.com/catalogsearch/result/${encodeURIComponent(medicineName.trim())}/all`,
  },
];

export function isValidPharmacyUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const allowedHosts = new Set([
      'www.apollopharmacy.in',
      'www.1mg.com',
      'pharmeasy.in',
      'www.netmeds.com',
    ]);
    return allowedHosts.has(parsed.hostname);
  } catch {
    return false;
  }
}
