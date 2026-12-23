import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.ts';
import { medicines } from '../src/db/schema.ts';
import { SEED_MEDICINES, type SeedMedicine } from '../src/db/seedData.ts';

const OUT_DIR = path.resolve('public/images/medicines');
fs.mkdirSync(OUT_DIR, { recursive: true });

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapText(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (lines.length < maxLines && current) lines.push(current);
  if (lines.length > 0 && lines[lines.length - 1].length > maxChars) {
    lines[lines.length - 1] = lines[lines.length - 1].slice(0, maxChars - 1) + '…';
  }
  return lines;
}

const CATEGORY_HUES: Record<string, number> = {
  'Fever & Pain Relief': 198,
  'Allergy & Antihistamine': 266,
  'Acidity & Digestion': 158,
  'Antibiotics & Infection': 12,
  'Diabetes Care': 224,
  'Blood Pressure & Heart': 346,
  'Cholesterol & Lipid Care': 28,
  'Migraine & Neurology': 284,
  'Thyroid Care': 182,
  'Cough & Respiratory': 190,
  'Asthma & Breathing': 206,
  'Eye & Nasal Care': 174,
  'Vitamins & Supplements': 42,
  'Antiseptic & Topical': 32,
};

function getPalette(med: SeedMedicine, index: number) {
  const hash = crypto.createHash('sha256').update(`${index}:${med.name}:${med.strength}`).digest();
  const baseHue = CATEGORY_HUES[med.category] ?? ((index * 47) % 360);
  // Shift hue deterministically per medicine so even medicines in the same category look visibly distinct
  const hueOffset = ((hash[0] % 9) - 4) * 14 + (index % 5) * 9;
  const hue = ((baseHue + hueOffset) % 360 + 360) % 360;
  const accentHue = (hue + 38 + (hash[1] % 60)) % 360;
  const pillHue = (hue + 145 + (hash[2] % 90)) % 360;
  return {
    bgLight: `hsl(${hue}, 52%, 96%)`,
    bgMid: `hsl(${hue}, 42%, 91%)`,
    primary: `hsl(${hue}, 68%, 32%)`,
    primaryBright: `hsl(${hue}, 62%, 44%)`,
    accent: `hsl(${accentHue}, 70%, 46%)`,
    pillA: `hsl(${pillHue}, 58%, 50%)`,
    pillB: `hsl(${hue}, 40%, 96%)`,
    ink: `hsl(${hue}, 38%, 16%)`,
    muted: `hsl(${hue}, 18%, 42%)`,
    seed: hash,
  };
}

function renderGraphic(med: SeedMedicine, p: ReturnType<typeof getPalette>): string {
  const form = med.dosageForm;
  const shapeVariant = p.seed[3] % 3;
  if (form === 'Capsule') {
    const capAngle = -28 + (p.seed[4] % 56);
    return `
      <g transform="translate(388, 128) rotate(${capAngle})">
        <rect x="-56" y="-22" width="112" height="44" rx="22" fill="#FFFFFF" stroke="${p.primary}" stroke-width="2.5"/>
        <path d="M -34 -22 H 0 V 22 H -34 A 22 22 0 0 1 -34 -22 Z" fill="${p.primaryBright}"/>
        <path d="M 0 -22 H 34 A 22 22 0 0 1 34 22 H 0 Z" fill="${p.pillA}"/>
        <rect x="-38" y="-13" width="30" height="7" rx="3.5" fill="rgba(255,255,255,0.45)"/>
        <rect x="6" y="-13" width="28" height="7" rx="3.5" fill="rgba(255,255,255,0.35)"/>
      </g>
      <g transform="translate(342, 184) rotate(${-capAngle * 0.6}) scale(0.74)">
        <rect x="-56" y="-22" width="112" height="44" rx="22" fill="#FFFFFF" stroke="${p.primary}" stroke-width="2"/>
        <path d="M -34 -22 H 0 V 22 H -34 A 22 22 0 0 1 -34 -22 Z" fill="${p.accent}"/>
        <path d="M 0 -22 H 34 A 22 22 0 0 1 34 22 H 0 Z" fill="${p.bgMid}"/>
        <rect x="-36" y="-12" width="26" height="6" rx="3" fill="rgba(255,255,255,0.45)"/>
      </g>
    `;
  }
  if (form === 'Syrup') {
    return `
      <g transform="translate(382, 146)">
        <rect x="-18" y="-92" width="36" height="22" rx="4" fill="${p.primary}"/>
        <rect x="-14" y="-70" width="28" height="14" rx="2" fill="${p.accent}"/>
        <path d="M -34 -56 L 34 -56 Q 48 -46 48 -24 V 66 Q 48 80 34 80 H -34 Q -48 80 -48 66 V -24 Q -48 -46 -34 -56 Z" fill="${p.primaryBright}" fill-opacity="0.22" stroke="${p.primary}" stroke-width="2.5"/>
        <rect x="-42" y="-12" width="84" height="68" rx="6" fill="#FFFFFF" stroke="${p.primary}" stroke-width="1.5"/>
        <rect x="-42" y="-12" width="84" height="14" rx="3" fill="${p.primary}"/>
        <rect x="-30" y="12" width="60" height="8" rx="4" fill="${p.accent}"/>
        <rect x="-30" y="26" width="44" height="6" rx="3" fill="${p.bgMid}"/>
        <rect x="-30" y="38" width="52" height="5" rx="2.5" fill="${p.bgMid}"/>
        <rect x="28" y="-44" width="8" height="26" rx="4" fill="rgba(255,255,255,0.55)"/>
      </g>
    `;
  }
  if (form === 'Inhaler') {
    return `
      <g transform="translate(382, 152)">
        <rect x="-20" y="-92" width="40" height="72" rx="6" fill="${p.bgMid}" stroke="${p.primary}" stroke-width="2.5"/>
        <rect x="-12" y="-78" width="24" height="36" rx="3" fill="${p.accent}"/>
        <path d="M -28 -26 H 28 V 52 Q 28 70 10 70 H -52 Q -62 70 -62 56 V 32 Q -62 20 -50 20 H -28 Z" fill="${p.primaryBright}" stroke="${p.primary}" stroke-width="2.5"/>
        <rect x="-66" y="26" width="24" height="36" rx="5" fill="${p.primary}"/>
        <circle cx="0" cy="12" r="10" fill="rgba(255,255,255,0.35)"/>
        <rect x="-16" y="-86" width="7" height="56" rx="3.5" fill="rgba(255,255,255,0.5)"/>
      </g>
    `;
  }
  if (form === 'Drops') {
    return `
      <g transform="translate(382, 152)">
        <path d="M 0 -92 L 12 -64 H -12 Z" fill="${p.primary}"/>
        <rect x="-16" y="-64" width="32" height="16" rx="4" fill="${p.accent}"/>
        <rect x="-26" y="-48" width="52" height="20" rx="6" fill="${p.primaryBright}"/>
        <rect x="-36" y="-28" width="72" height="96" rx="18" fill="#FFFFFF" stroke="${p.primary}" stroke-width="2.5"/>
        <rect x="-36" y="4" width="72" height="44" fill="${p.bgMid}"/>
        <path d="M 0 12 C 10 24 12 31 12 36 A 12 12 0 1 1 -12 36 C -12 31 -10 24 0 12 Z" fill="${p.accent}"/>
        <rect x="-26" y="-18" width="8" height="72" rx="4" fill="${p.primaryBright}" fill-opacity="0.22"/>
      </g>
    `;
  }
  // Tablet variants (blister grid / round scored / oblong caplet)
  if (shapeVariant === 0) {
    return `
      <g transform="translate(382, 150) rotate(${-10 + (p.seed[4] % 20)})">
        <rect x="-74" y="-58" width="148" height="116" rx="16" fill="#FFFFFF" stroke="${p.primary}" stroke-width="2.5"/>
        ${[0, 1].map((row) =>
          [0, 1, 2].map((col) => {
            const cx = -42 + col * 42;
            const cy = -24 + row * 48;
            return `
              <circle cx="${cx}" cy="${cy}" r="16" fill="${p.bgMid}" stroke="${p.primaryBright}" stroke-width="1.5"/>
              <circle cx="${cx}" cy="${cy}" r="11" fill="${(row + col) % 2 === 0 ? p.pillA : p.accent}"/>
              <line x1="${cx - 8}" y1="${cy}" x2="${cx + 8}" y2="${cy}" stroke="rgba(255,255,255,0.65)" stroke-width="1.6"/>
            `;
          }).join('')
        ).join('')}
      </g>
    `;
  }
  if (shapeVariant === 1) {
    return `
      <g transform="translate(382, 146)">
        <circle cx="-24" cy="-16" r="42" fill="#FFFFFF" stroke="${p.primary}" stroke-width="3"/>
        <circle cx="-24" cy="-16" r="34" fill="${p.pillA}" fill-opacity="0.9"/>
        <line x1="-54" y1="-16" x2="6" y2="-16" stroke="rgba(255,255,255,0.75)" stroke-width="3"/>
        <circle cx="34" cy="30" r="32" fill="#FFFFFF" stroke="${p.primary}" stroke-width="2.5"/>
        <circle cx="34" cy="30" r="24" fill="${p.accent}"/>
        <line x1="14" y1="30" x2="54" y2="30" stroke="rgba(255,255,255,0.75)" stroke-width="2.5"/>
      </g>
    `;
  }
  return `
    <g transform="translate(382, 150) rotate(${-22 + (p.seed[5] % 44)})">
      <rect x="-66" y="-26" width="132" height="52" rx="26" fill="${p.pillA}" stroke="${p.primary}" stroke-width="2.8"/>
      <line x1="0" y1="-22" x2="0" y2="22" stroke="rgba(255,255,255,0.78)" stroke-width="2.8"/>
      <rect x="-46" y="-15" width="38" height="8" rx="4" fill="rgba(255,255,255,0.42)"/>
    </g>
    <g transform="translate(362, 198) rotate(${14 - (p.seed[5] % 28)}) scale(0.76)">
      <rect x="-66" y="-26" width="132" height="52" rx="26" fill="${p.accent}" stroke="${p.primary}" stroke-width="2.4"/>
      <line x1="0" y1="-22" x2="0" y2="22" stroke="rgba(255,255,255,0.78)" stroke-width="2.4"/>
    </g>
  `;
}

function buildSvg(med: SeedMedicine, index: number): string {
  const p = getPalette(med, index);
  const titleLines = wrapText(med.name, 20, 2);
  const ingredientLines = wrapText(med.activeIngredient || med.genericName, 30, 2);
  const code = `MB-${String(index + 1).padStart(3, '0')}`;
  const titleSvg = titleLines
    .map(
      (line, i) =>
        `<text x="34" y="${122 + i * 31}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="25" font-weight="800" fill="${p.ink}">${escapeXml(line)}</text>`,
    )
    .join('');
  const ingStartY = 122 + titleLines.length * 31 + 2;
  const ingSvg = ingredientLines
    .map(
      (line, i) =>
        `<text x="34" y="${ingStartY + i * 17}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="12.5" font-weight="600" fill="${p.muted}">${escapeXml(line)}</text>`,
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 300" width="480" height="300" role="img" aria-label="${escapeXml(med.name)}">
  <defs>
    <linearGradient id="bg-${index}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${p.bgLight}"/>
      <stop offset="100%" stop-color="${p.bgMid}"/>
    </linearGradient>
    <pattern id="dots-${index}" width="18" height="18" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="${p.primary}" fill-opacity="0.07"/>
    </pattern>
  </defs>
  <rect width="480" height="300" rx="20" fill="url(#bg-${index})"/>
  <rect width="480" height="300" rx="20" fill="url(#dots-${index})"/>
  <rect x="0" y="0" width="480" height="14" rx="4" fill="${p.primary}"/>
  <rect x="0" y="10" width="160" height="4" fill="${p.accent}"/>
  <circle cx="388" cy="148" r="96" fill="#FFFFFF" fill-opacity="0.62"/>
  <circle cx="388" cy="148" r="76" fill="${p.primary}" fill-opacity="0.06"/>
  ${renderGraphic(med, p)}
  <rect x="34" y="42" width="142" height="24" rx="6" fill="${p.primary}" fill-opacity="0.12"/>
  <text x="44" y="58" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="11" font-weight="700" letter-spacing="0.6" fill="${p.primary}">${escapeXml(med.dosageForm.toUpperCase())} · ${escapeXml(med.strength)}</text>
  ${titleSvg}
  ${ingSvg}
  <line x1="34" y1="242" x2="296" y2="242" stroke="${p.primary}" stroke-opacity="0.16" stroke-width="1.5"/>
  <text x="34" y="264" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="11.5" font-weight="700" fill="${p.primary}">${escapeXml(med.category)}</text>
  <text x="34" y="281" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" font-size="10.5" font-weight="500" fill="${p.muted}">${escapeXml(med.manufacturer)} · Pack of ${med.typicalUnitCount}</text>
  <rect x="394" y="256" width="62" height="22" rx="6" fill="${p.primary}"/>
  <text x="425" y="271" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, monospace" font-size="10.5" font-weight="700" fill="#FFFFFF">${code}</text>
</svg>
`;
}

async function main() {
  const uniqueUrls = new Set<string>();
  const urlByName = new Map<string, string>();

  SEED_MEDICINES.forEach((med, idx) => {
    const filename = `med-${String(idx + 1).padStart(2, '0')}-${slugify(med.name)}.svg`;
    const filePath = path.join(OUT_DIR, filename);
    const svg = buildSvg(med, idx);
    fs.writeFileSync(filePath, svg, 'utf8');
    const url = `/images/medicines/${filename}`;
    uniqueUrls.add(url);
    urlByName.set(med.name, url);
  });

  console.log(`Generated ${uniqueUrls.size} unique SVG packaging assets in ${OUT_DIR}`);

  // Update src/db/seedData.ts so future fresh seeds immediately use unique URLs
  let seedContent = fs.readFileSync('src/db/seedData.ts', 'utf8');
  let replacedCount = 0;
  for (const [name, url] of urlByName.entries()) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(name:\\s*'${escaped}'[\\s\\S]*?imageUrl:\\s*)(?:IMG_[A-Z]+|'[^']*')`, 'm');
    if (regex.test(seedContent)) {
      seedContent = seedContent.replace(regex, `$1'${url}'`);
      replacedCount++;
    }
  }
  fs.writeFileSync('src/db/seedData.ts', seedContent, 'utf8');
  console.log(`Updated ${replacedCount}/${SEED_MEDICINES.length} imageUrl entries in src/db/seedData.ts`);

  // Update existing rows in PostgreSQL medicines table
  let dbUpdated = 0;
  for (const [name, url] of urlByName.entries()) {
    const updated = await db
      .update(medicines)
      .set({ imageUrl: url })
      .where(eq(medicines.name, name))
      .returning({ id: medicines.id });
    if (updated.length > 0) dbUpdated++;
  }
  console.log(`Updated ${dbUpdated} medicine rows in PostgreSQL`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
